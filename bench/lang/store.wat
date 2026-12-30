(module
  (global $last (mut i32) (i32.const 0))

  (func (export "update") (param $now_ms i32)
    (global.set $last (local.get $now_ms)))

  (func (export "on_action") (param $down i32)
    (global.set $last (local.get $down)))

  (func (export "get_last") (result i32)
    (global.get $last)))
