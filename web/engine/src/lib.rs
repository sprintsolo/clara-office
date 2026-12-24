//! One request line in, one response line out, over linear memory.

use std::cell::RefCell;

use xlsx_sidecar::protocol::Engine;

thread_local! {
    static ENGINE: RefCell<Engine> = RefCell::new(Engine::new());
    static RESPONSE: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

/// A buffer of `len` bytes for the host to fill; `engine_handle` takes it back.
#[unsafe(no_mangle)]
pub extern "C" fn engine_alloc(len: usize) -> *mut u8 {
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// Handles one request line and returns the response length (0: no response).
///
/// # Safety
/// `pointer` must come from `engine_alloc(len)` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn engine_handle(pointer: *mut u8, len: usize) -> usize {
    let request = unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(pointer, len)) };
    let line = String::from_utf8_lossy(&request);
    let response = ENGINE
        .with_borrow_mut(|engine| engine.handle_line(&line))
        .unwrap_or_default();
    RESPONSE.with_borrow_mut(|slot| {
        *slot = response.into_bytes();
        slot.len()
    })
}

/// Address of the last response; valid until the next `engine_handle`.
#[unsafe(no_mangle)]
pub extern "C" fn engine_response() -> *const u8 {
    RESPONSE.with_borrow(|slot| slot.as_ptr())
}
