//! Synchronous image decoding, resizing and encoding over linear memory.

use std::cell::RefCell;
use std::io::Cursor;

use image::codecs::jpeg::JpegEncoder;
use image::codecs::png::{CompressionType, FilterType as PngFilterType, PngEncoder};
use image::imageops::{FilterType, resize};
use image::{ColorType, ImageEncoder, ImageReader, Limits, RgbaImage};

const MAX_DIM: u32 = 16_384;
const MAX_PIXELS: u64 = 150_000_000;

thread_local! {
    static RESULT: RefCell<Vec<u8>> = const { RefCell::new(Vec::new()) };
}

fn dims_ok(w: u32, h: u32) -> bool {
    w > 0 && h > 0 && w <= MAX_DIM && h <= MAX_DIM && (w as u64) * (h as u64) <= MAX_PIXELS
}

fn take_bytes(ptr: *mut u8, len: usize) -> Box<[u8]> {
    if ptr.is_null() || len == 0 {
        return Box::new([]);
    }
    unsafe { Box::from_raw(std::ptr::slice_from_raw_parts_mut(ptr, len)) }
}

fn store_result(bytes: Vec<u8>) {
    RESULT.with_borrow_mut(|slot| *slot = bytes);
}

fn clear_result() {
    RESULT.with_borrow_mut(|slot| {
        slot.clear();
        slot.shrink_to_fit();
    });
}

/// Allocates a buffer of `len` bytes for the host to fill.
#[unsafe(no_mangle)]
pub extern "C" fn codec_alloc(len: usize) -> *mut u8 {
    if len == 0 {
        return std::ptr::null_mut();
    }
    Box::into_raw(vec![0u8; len].into_boxed_slice()).cast()
}

/// Address of the last output buffer; valid until the next codec call.
#[unsafe(no_mangle)]
pub extern "C" fn codec_result_ptr() -> *const u8 {
    RESULT.with_borrow(|slot| slot.as_ptr())
}

/// Byte length of the last output buffer.
#[unsafe(no_mangle)]
pub extern "C" fn codec_result_len() -> usize {
    RESULT.with_borrow(|slot| slot.len())
}

/// Releases the last output buffer to free linear memory.
#[unsafe(no_mangle)]
pub extern "C" fn codec_result_clear() {
    clear_result();
}

/// Decodes encoded image bytes into RGBA8 pixels in the result buffer.
/// Returns `(width << 32) | height`, or `0` when the image cannot be decoded.
///
/// # Safety
/// `ptr` must come from `codec_alloc(len)` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn codec_decode(ptr: *mut u8, len: usize) -> u64 {
    let input = take_bytes(ptr, len);
    let Ok(mut reader) = ImageReader::new(Cursor::new(&*input)).with_guessed_format() else {
        clear_result();
        return 0;
    };
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_DIM);
    limits.max_image_height = Some(MAX_DIM);
    limits.max_alloc = Some(MAX_PIXELS * 4 + 16 * 1024 * 1024);
    reader.limits(limits);

    let Ok((w, h)) = reader.into_dimensions() else {
        clear_result();
        return 0;
    };
    if !dims_ok(w, h) {
        clear_result();
        return 0;
    }

    let Ok(mut reader) = ImageReader::new(Cursor::new(&*input)).with_guessed_format() else {
        clear_result();
        return 0;
    };
    let mut limits = Limits::default();
    limits.max_image_width = Some(MAX_DIM);
    limits.max_image_height = Some(MAX_DIM);
    limits.max_alloc = Some(MAX_PIXELS * 4 + 16 * 1024 * 1024);
    reader.limits(limits);

    let Ok(img) = reader.decode() else {
        clear_result();
        return 0;
    };
    let rgba = img.into_rgba8();
    let (rw, rh) = rgba.dimensions();
    if !dims_ok(rw, rh) {
        clear_result();
        return 0;
    }
    store_result(rgba.into_raw());
    ((rw as u64) << 32) | (rh as u64)
}

fn has_transparency(rgba: &[u8]) -> bool {
    rgba.chunks_exact(4).any(|px| px[3] != 255)
}

fn premultiply(rgba: &mut [u8]) {
    for px in rgba.chunks_exact_mut(4) {
        let a = px[3] as u32;
        if a == 0 {
            px[0] = 0;
            px[1] = 0;
            px[2] = 0;
        } else if a < 255 {
            px[0] = ((px[0] as u32 * a + 127) / 255) as u8;
            px[1] = ((px[1] as u32 * a + 127) / 255) as u8;
            px[2] = ((px[2] as u32 * a + 127) / 255) as u8;
        }
    }
}

fn unpremultiply(rgba: &mut [u8]) {
    for px in rgba.chunks_exact_mut(4) {
        let a = px[3] as u32;
        if a > 0 && a < 255 {
            px[0] = ((px[0] as u32 * 255 + a / 2) / a).min(255) as u8;
            px[1] = ((px[1] as u32 * 255 + a / 2) / a).min(255) as u8;
            px[2] = ((px[2] as u32 * 255 + a / 2) / a).min(255) as u8;
        }
    }
}

/// Resizes RGBA8 pixels (`w * h * 4`) to `new_w * new_h * 4` in the result buffer.
/// `quality`: 0 = Triangle (good), 1 = CatmullRom (better), 2 = Lanczos3 (best).
/// Returns 1 on success, 0 on failure.
///
/// # Safety
/// `ptr` must come from `codec_alloc(w * h * 4)` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn codec_resize(
    ptr: *mut u8,
    w: u32,
    h: u32,
    new_w: u32,
    new_h: u32,
    quality: u32,
) -> u32 {
    if !dims_ok(w, h) || !dims_ok(new_w, new_h) {
        let _ = take_bytes(ptr, (w as usize).saturating_mul(h as usize).saturating_mul(4));
        clear_result();
        return 0;
    }
    let byte_len = (w as usize) * (h as usize) * 4;
    let mut input = take_bytes(ptr, byte_len).into_vec();
    if w == new_w && h == new_h {
        store_result(input);
        return 1;
    }
    let transparent = has_transparency(&input);
    if transparent {
        premultiply(&mut input);
    }
    let Some(img) = RgbaImage::from_raw(w, h, input) else {
        clear_result();
        return 0;
    };
    let filter = match quality {
        0 => FilterType::Triangle,
        1 => FilterType::CatmullRom,
        _ => FilterType::Lanczos3,
    };
    let mut out = resize(&img, new_w, new_h, filter).into_raw();
    if transparent {
        unpremultiply(&mut out);
    }
    store_result(out);
    1
}

/// Encodes RGBA8 pixels as PNG (RGB8 when opaque, RGBA8 otherwise).
/// Returns 1 on success, 0 on failure.
///
/// # Safety
/// `ptr` must come from `codec_alloc(w * h * 4)` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn codec_encode_png(ptr: *mut u8, w: u32, h: u32) -> u32 {
    if !dims_ok(w, h) {
        let _ = take_bytes(ptr, (w as usize).saturating_mul(h as usize).saturating_mul(4));
        clear_result();
        return 0;
    }
    let byte_len = (w as usize) * (h as usize) * 4;
    let input = take_bytes(ptr, byte_len);
    let mut out = Vec::new();
    let encoder =
        PngEncoder::new_with_quality(&mut out, CompressionType::Default, PngFilterType::Adaptive);
    let ok = if !has_transparency(&input) {
        let mut rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);
        for px in input.chunks_exact(4) {
            rgb.extend_from_slice(&px[..3]);
        }
        encoder.write_image(&rgb, w, h, ColorType::Rgb8.into()).is_ok()
    } else {
        encoder.write_image(&input, w, h, ColorType::Rgba8.into()).is_ok()
    };
    if ok {
        store_result(out);
        1
    } else {
        clear_result();
        0
    }
}

/// Encodes RGBA8 pixels as RGB8 JPEG (compositing transparency over white) at `quality` (1..=100).
/// Returns 1 on success, 0 on failure.
///
/// # Safety
/// `ptr` must come from `codec_alloc(w * h * 4)` and must not be used again.
#[unsafe(no_mangle)]
pub unsafe extern "C" fn codec_encode_jpeg(ptr: *mut u8, w: u32, h: u32, quality: u32) -> u32 {
    if !dims_ok(w, h) {
        let _ = take_bytes(ptr, (w as usize).saturating_mul(h as usize).saturating_mul(4));
        clear_result();
        return 0;
    }
    let byte_len = (w as usize) * (h as usize) * 4;
    let input = take_bytes(ptr, byte_len);
    let mut rgb = Vec::with_capacity((w as usize) * (h as usize) * 3);
    for px in input.chunks_exact(4) {
        let a = px[3] as u32;
        if a == 255 {
            rgb.extend_from_slice(&px[..3]);
        } else if a == 0 {
            rgb.extend_from_slice(&[255, 255, 255]);
        } else {
            let inv = 255 - a;
            rgb.push(((px[0] as u32 * a + 255 * inv + 127) / 255) as u8);
            rgb.push(((px[1] as u32 * a + 255 * inv + 127) / 255) as u8);
            rgb.push(((px[2] as u32 * a + 255 * inv + 127) / 255) as u8);
        }
    }
    let mut out = Vec::new();
    let q = quality.clamp(1, 100) as u8;
    let encoder = JpegEncoder::new_with_quality(&mut out, q);
    if encoder.write_image(&rgb, w, h, ColorType::Rgb8.into()).is_ok() {
        store_result(out);
        1
    } else {
        clear_result();
        0
    }
}
