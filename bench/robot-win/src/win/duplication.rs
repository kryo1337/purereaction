use super::{failed, time};
use crate::clock::NS_PER_MS;
use crate::colour::Rgb;
use crate::command::Position;
use windows::Win32::Foundation::HMODULE;
use windows::Win32::Graphics::Direct3D::D3D_DRIVER_TYPE_UNKNOWN;
use windows::Win32::Graphics::Direct3D11::{
    D3D11_BOX, D3D11_CPU_ACCESS_READ, D3D11_CREATE_DEVICE_BGRA_SUPPORT, D3D11_MAP_READ,
    D3D11_MAPPED_SUBRESOURCE, D3D11_SDK_VERSION, D3D11_TEXTURE2D_DESC, D3D11_USAGE_STAGING,
    D3D11CreateDevice, ID3D11Device, ID3D11DeviceContext, ID3D11Texture2D,
};
use windows::Win32::Graphics::Dxgi::Common::{
    DXGI_FORMAT_B8G8R8A8_UNORM, DXGI_MODE_ROTATION_IDENTITY, DXGI_MODE_ROTATION_UNSPECIFIED,
    DXGI_SAMPLE_DESC,
};
use windows::Win32::Graphics::Dxgi::{
    CreateDXGIFactory1, DXGI_ERROR_ACCESS_LOST, DXGI_ERROR_NOT_FOUND, DXGI_ERROR_WAIT_TIMEOUT,
    DXGI_OUTDUPL_FRAME_INFO, IDXGIAdapter, IDXGIFactory1, IDXGIOutput, IDXGIOutput1,
    IDXGIOutputDuplication, IDXGIResource,
};
use windows::core::Interface;

const WAIT_LIMIT_MS: i64 = 200;

#[derive(Clone, Copy)]
pub struct Frame {
    pub present_ns: i64,
    pub arrival_ns: i64,
    pub colour: Rgb,
    pub accumulated: u32,
}

pub struct Duplication {
    sample: Position,
    link: Option<Link>,
    reopened: bool,
}

impl Duplication {
    pub fn open(sample: Position) -> Result<Self, String> {
        Ok(Duplication {
            sample,
            link: Some(Link::open(sample)?),
            reopened: false,
        })
    }

    pub fn next_frame(&mut self, deadline: i64) -> Result<Option<Frame>, String> {
        loop {
            let rest = deadline.saturating_sub(time::now_ns());
            if rest <= 0 {
                return Ok(None);
            }
            let timeout_ms = (rest / NS_PER_MS + 1).min(WAIT_LIMIT_MS) as u32;
            let link = match &self.link {
                Some(link) => link,
                None => self.link.insert(Link::open(self.sample)?),
            };
            match link.acquire(timeout_ms, self.sample)? {
                Acquired::Frame(frame) => return Ok(Some(frame)),
                Acquired::Nothing => {}
                Acquired::Lost(message) if self.reopened => return Err(message),
                Acquired::Lost(_) => {
                    self.reopened = true;
                    self.link = None;
                }
            }
        }
    }
}

enum Acquired {
    Frame(Frame),
    Nothing,
    Lost(String),
}

struct Link {
    duplication: IDXGIOutputDuplication,
    context: ID3D11DeviceContext,
    staging: ID3D11Texture2D,
}

impl Link {
    fn open(sample: Position) -> Result<Self, String> {
        let (adapter, output) = primary_output()?;
        let (device, context) = create_device(&adapter)?;
        let staging = create_staging(&device)?;
        let output: IDXGIOutput1 = output
            .cast()
            .map_err(|error| failed("QueryInterface(IDXGIOutput1)", &error))?;
        let duplication = unsafe { output.DuplicateOutput(&device) }
            .map_err(|error| failed("DuplicateOutput", &error))?;
        let description = unsafe { duplication.GetDesc() };
        if ![DXGI_MODE_ROTATION_IDENTITY, DXGI_MODE_ROTATION_UNSPECIFIED]
            .contains(&description.Rotation)
        {
            return Err("desktop duplication of a rotated display is not supported".into());
        }
        let (width, height) = (description.ModeDesc.Width, description.ModeDesc.Height);
        if sample.x as u32 >= width || sample.y as u32 >= height {
            return Err(format!(
                "the sample is outside the {width}x{height} image of the duplication"
            ));
        }
        Ok(Link {
            duplication,
            context,
            staging,
        })
    }

    fn acquire(&self, timeout_ms: u32, sample: Position) -> Result<Acquired, String> {
        let mut info = DXGI_OUTDUPL_FRAME_INFO::default();
        let mut resource: Option<IDXGIResource> = None;
        let acquired = unsafe {
            self.duplication
                .AcquireNextFrame(timeout_ms, &mut info, &mut resource)
        };
        let arrival_ns = time::now_ns();
        if let Err(error) = acquired {
            let message = failed("AcquireNextFrame", &error);
            return match error.code() {
                DXGI_ERROR_WAIT_TIMEOUT => Ok(Acquired::Nothing),
                DXGI_ERROR_ACCESS_LOST => Ok(Acquired::Lost(message)),
                _ => Err(message),
            };
        }
        let colour = match info.LastPresentTime {
            0 => Ok(None),
            _ => self.read(resource.as_ref(), sample).map(Some),
        };
        drop(resource);
        let released = unsafe { self.duplication.ReleaseFrame() };
        let colour = colour?;
        if let Err(error) = released
            && error.code() != DXGI_ERROR_ACCESS_LOST
        {
            return Err(failed("ReleaseFrame", &error));
        }
        Ok(colour.map_or(Acquired::Nothing, |colour| {
            Acquired::Frame(Frame {
                present_ns: time::qpc_to_ns(info.LastPresentTime),
                arrival_ns,
                colour,
                accumulated: info.AccumulatedFrames,
            })
        }))
    }

    fn read(&self, resource: Option<&IDXGIResource>, sample: Position) -> Result<Rgb, String> {
        let texture: ID3D11Texture2D = resource
            .ok_or("AcquireNextFrame gave no desktop image")?
            .cast()
            .map_err(|error| failed("QueryInterface(ID3D11Texture2D)", &error))?;
        let (left, top) = (sample.x as u32, sample.y as u32);
        let area = D3D11_BOX {
            left,
            top,
            front: 0,
            right: left + 1,
            bottom: top + 1,
            back: 1,
        };
        let mut mapped = D3D11_MAPPED_SUBRESOURCE::default();
        unsafe {
            self.context
                .CopySubresourceRegion(&self.staging, 0, 0, 0, 0, &texture, 0, Some(&area));
            self.context
                .Map(&self.staging, 0, D3D11_MAP_READ, 0, Some(&mut mapped))
                .map_err(|error| failed("Map", &error))?;
            let raw = match mapped.pData.is_null() {
                true => None,
                false => Some(mapped.pData.cast::<u32>().read_unaligned()),
            };
            self.context.Unmap(&self.staging, 0);
            raw.map(Rgb::from_xrgb)
                .ok_or_else(|| "Map gave no pixel".into())
        }
    }
}

fn primary_output() -> Result<(IDXGIAdapter, IDXGIOutput), String> {
    let factory: IDXGIFactory1 =
        unsafe { CreateDXGIFactory1() }.map_err(|error| failed("CreateDXGIFactory1", &error))?;
    for adapter_index in 0.. {
        let adapter = match unsafe { factory.EnumAdapters(adapter_index) } {
            Ok(adapter) => adapter,
            Err(error) if error.code() == DXGI_ERROR_NOT_FOUND => break,
            Err(error) => return Err(failed("EnumAdapters", &error)),
        };
        for output_index in 0.. {
            let output = match unsafe { adapter.EnumOutputs(output_index) } {
                Ok(output) => output,
                Err(error) if error.code() == DXGI_ERROR_NOT_FOUND => break,
                Err(error) => return Err(failed("EnumOutputs", &error)),
            };
            let description = unsafe { output.GetDesc() }
                .map_err(|error| failed("IDXGIOutput.GetDesc", &error))?;
            let corner = description.DesktopCoordinates;
            if description.AttachedToDesktop.as_bool() && (corner.left, corner.top) == (0, 0) {
                return Ok((adapter, output));
            }
        }
    }
    Err("no DXGI adapter has the primary display".into())
}

fn create_device(adapter: &IDXGIAdapter) -> Result<(ID3D11Device, ID3D11DeviceContext), String> {
    let mut device = None;
    let mut context = None;
    unsafe {
        D3D11CreateDevice(
            adapter,
            D3D_DRIVER_TYPE_UNKNOWN,
            HMODULE::default(),
            D3D11_CREATE_DEVICE_BGRA_SUPPORT,
            None,
            D3D11_SDK_VERSION,
            Some(&mut device),
            None,
            Some(&mut context),
        )
    }
    .map_err(|error| failed("D3D11CreateDevice", &error))?;
    device
        .zip(context)
        .ok_or_else(|| "D3D11CreateDevice gave no device".into())
}

fn create_staging(device: &ID3D11Device) -> Result<ID3D11Texture2D, String> {
    let description = D3D11_TEXTURE2D_DESC {
        Width: 1,
        Height: 1,
        MipLevels: 1,
        ArraySize: 1,
        Format: DXGI_FORMAT_B8G8R8A8_UNORM,
        SampleDesc: DXGI_SAMPLE_DESC {
            Count: 1,
            Quality: 0,
        },
        Usage: D3D11_USAGE_STAGING,
        BindFlags: 0,
        CPUAccessFlags: D3D11_CPU_ACCESS_READ.0 as u32,
        MiscFlags: 0,
    };
    let mut staging = None;
    unsafe { device.CreateTexture2D(&description, None, Some(&mut staging)) }
        .map_err(|error| failed("CreateTexture2D", &error))?;
    staging.ok_or_else(|| "CreateTexture2D gave no texture".into())
}
