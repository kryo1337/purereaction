use crate::events::{Inbox, PanelKind, Size};
use wayland_client::QueueHandle;
use wayland_client::protocol::{
    wl_buffer::WlBuffer, wl_compositor::WlCompositor, wl_output::WlOutput, wl_surface::WlSurface,
};
use wayland_protocols_wlr::layer_shell::v1::client::{
    zwlr_layer_shell_v1::{Layer, ZwlrLayerShellV1},
    zwlr_layer_surface_v1::{Anchor, KeyboardInteractivity, ZwlrLayerSurfaceV1},
};

pub struct Panel {
    pub surface: WlSurface,
    layer: ZwlrLayerSurfaceV1,
    size: Size,
}

pub struct PanelSpec {
    pub kind: PanelKind,
    pub namespace: &'static str,
    pub anchor: Anchor,
    pub size: Size,
}

impl Panel {
    pub fn open(
        compositor: &WlCompositor,
        shell: &ZwlrLayerShellV1,
        output: &WlOutput,
        handle: &QueueHandle<Inbox>,
        spec: PanelSpec,
    ) -> Self {
        let surface = compositor.create_surface(handle, ());
        let layer = shell.get_layer_surface(
            &surface,
            Some(output),
            Layer::Overlay,
            spec.namespace.into(),
            handle,
            spec.kind,
        );
        layer.set_size(spec.size.width as u32, spec.size.height as u32);
        layer.set_anchor(spec.anchor);
        layer.set_exclusive_zone(-1);
        layer.set_keyboard_interactivity(KeyboardInteractivity::None);
        if spec.kind == PanelKind::Feedback {
            let nothing = compositor.create_region(handle, ());
            surface.set_input_region(Some(&nothing));
            nothing.destroy();
        }
        surface.commit();
        Panel {
            surface,
            layer,
            size: spec.size,
        }
    }

    pub fn show(&self, buffer: &WlBuffer) {
        self.surface.attach(Some(buffer), 0, 0);
        self.surface
            .damage_buffer(0, 0, self.size.width, self.size.height);
        self.surface.commit();
    }

    pub fn close(&self) {
        self.layer.destroy();
        self.surface.destroy();
    }
}
