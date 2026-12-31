(module
  (global $rng (mut i64) (i64.const 0))
  (global $start_ms (mut i32) (i32.const 0))
  (global $delay_ms (mut i32) (i32.const 0))
  (global $reaction_ms (mut i32) (i32.const 0))
  (global $phase (mut i32) (i32.const 0))
  (global $clicked (mut i32) (i32.const 0))

  (func $ln (param $x f64) (result f64)
    (local $bits i64) (local $offset i64) (local $k f64) (local $f f64)
    (local $hfsq f64) (local $s f64) (local $z f64) (local $w f64)
    (local.set $offset
      (i64.sub
        (local.tee $bits (i64.reinterpret_f64 (local.get $x)))
        (i64.const 0x3fe6a09e00000000)))
    (local.set $k
      (f64.convert_i64_s (i64.shr_s (local.get $offset) (i64.const 52))))
    (local.set $f
      (f64.sub
        (f64.reinterpret_i64
          (i64.sub
            (local.get $bits)
            (i64.and (local.get $offset) (i64.const 0xfff0000000000000))))
        (f64.const 1)))
    (local.set $hfsq
      (f64.mul (f64.mul (f64.const 0.5) (local.get $f)) (local.get $f)))
    (local.set $s
      (f64.div (local.get $f) (f64.add (f64.const 2) (local.get $f))))
    (local.set $z (f64.mul (local.get $s) (local.get $s)))
    (local.set $w (f64.mul (local.get $z) (local.get $z)))
    (f64.mul
      (local.get $s)
      (f64.add
        (local.get $hfsq)
        (f64.add
          (f64.mul
            (local.get $z)
            (f64.add
              (f64.const 6.666666666666735130e-01)
              (f64.mul
                (local.get $w)
                (f64.add
                  (f64.const 2.857142874366239149e-01)
                  (f64.mul
                    (local.get $w)
                    (f64.add
                      (f64.const 1.818357216161805012e-01)
                      (f64.mul
                        (local.get $w)
                        (f64.const 1.479819860511658591e-01))))))))
          (f64.mul
            (local.get $w)
            (f64.add
              (f64.const 3.999999999940941908e-01)
              (f64.mul
                (local.get $w)
                (f64.add
                  (f64.const 2.222219843214978396e-01)
                  (f64.mul
                    (local.get $w)
                    (f64.const 1.531383769920937332e-01)))))))))
    (f64.add (f64.mul (local.get $k) (f64.const 1.90821492927058770002e-10)))
    (f64.sub (local.get $hfsq))
    (f64.add (local.get $f))
    (f64.add (f64.mul (local.get $k) (f64.const 6.93147180369123816490e-01))))

  (func $random_uniform (result f64)
    (local $x i64)
    (local.set $x (global.get $rng))
    (if (i64.eqz (local.get $x))
      (then (local.set $x (i64.const 0x9e3779b97f4a7c15))))
    (local.set $x
      (i64.xor (local.get $x) (i64.shr_u (local.get $x) (i64.const 12))))
    (local.set $x
      (i64.xor (local.get $x) (i64.shl (local.get $x) (i64.const 25))))
    (global.set $rng
      (local.tee $x
        (i64.xor (local.get $x) (i64.shr_u (local.get $x) (i64.const 27)))))
    (f64.add
      (f64.mul
        (f64.convert_i64_u
          (i64.shr_u
            (i64.mul (local.get $x) (i64.const 0x2545f4914f6cdd1d))
            (i64.const 11)))
        (f64.const 0x1p-53))
      (f64.const 0x1p-54)))

  (func $random_delay_ms (result i32)
    (local $delay f64)
    (loop $again
      (local.set $delay
        (f64.sub
          (f64.const 1500)
          (f64.mul
            (f64.const 800)
            (f64.add
              (call $ln (call $random_uniform))
              (call $ln (call $random_uniform))))))
      (br_if $again (f64.gt (local.get $delay) (f64.const 4000))))
    (i32.trunc_f64_u (local.get $delay)))

  (func $reset (export "reset")
    (global.set $start_ms (i32.const 0))
    (global.set $reaction_ms (i32.const 0))
    (global.set $phase (i32.const 0))
    (global.set $clicked (i32.const 0)))

  (func (export "init") (param $width i32) (param $height i32)
    (call $reset))

  (func (export "seed_rng") (param $seed i64)
    (global.set $rng (local.get $seed)))

  (func $elapsed (param $now_ms i32) (result i32)
    (if (result i32)
      (i32.and
        (i32.ne (global.get $start_ms) (i32.const 0))
        (i32.ge_u (local.get $now_ms) (global.get $start_ms)))
      (then (i32.sub (local.get $now_ms) (global.get $start_ms)))
      (else (i32.const 0))))

  (func (export "update") (param $now_ms i32)
    (block $changed
      (if (i32.eq (global.get $phase) (i32.const 1))
        (then
          (if (global.get $clicked)
            (then
              (global.set $phase (i32.const 4))
              (br $changed)))
          (if (i32.lt_u
              (call $elapsed (local.get $now_ms))
              (global.get $delay_ms))
            (then (return)))
          (global.set $phase (i32.const 2))
          (br $changed)))
      (if (i32.eqz (global.get $clicked))
        (then (return)))
      (if (i32.eq (global.get $phase) (i32.const 2))
        (then
          (global.set $reaction_ms (call $elapsed (local.get $now_ms)))
          (global.set $phase (i32.const 3)))
        (else
          (global.set $delay_ms (call $random_delay_ms))
          (global.set $phase (i32.const 1)))))
    (global.set $clicked (i32.const 0))
    (global.set $start_ms (local.get $now_ms)))

  (func (export "on_action") (param $down i32)
    (if (local.get $down)
      (then (global.set $clicked (i32.const 1)))))

  (func (export "rebase_ready") (param $now_ms i32)
    (if (i32.eq (global.get $phase) (i32.const 2))
      (then (global.set $start_ms (local.get $now_ms)))))

  (func (export "get_state") (result i32)
    (global.get $phase))

  (func (export "get_last_reaction_ms") (result i32)
    (global.get $reaction_ms))

  (func (export "get_ready_deadline_ms") (result i32)
    (if (result i32) (i32.eq (global.get $phase) (i32.const 1))
      (then (i32.add (global.get $start_ms) (global.get $delay_ms)))
      (else (i32.const 0)))))
