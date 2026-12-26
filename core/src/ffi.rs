use super::PatientIndex;
use std::ffi::{c_char, CStr, CString};
use std::{
    panic::{catch_unwind, AssertUnwindSafe},
    ptr, slice,
};

#[no_mangle]
pub extern "C" fn oh_index_new() -> *mut PatientIndex {
    Box::into_raw(Box::new(PatientIndex::new()))
}

// The Swift owner serializes calls and holds the pointers for the duration of each call.
#[no_mangle]
pub unsafe extern "C" fn oh_execute(
    index: *mut PatientIndex,
    command: *const c_char,
    bytes: *const u8,
    len: usize,
) -> *mut c_char {
    if index.is_null()
        || command.is_null()
        || (len != 0 && bytes.is_null())
        || len > isize::MAX as usize
    {
        return ptr::null_mut();
    }
    catch_unwind(AssertUnwindSafe(|| {
        let Ok(request) = CStr::from_ptr(command).to_str() else {
            return ptr::null_mut();
        };
        let payload = if len == 0 {
            &[]
        } else {
            slice::from_raw_parts(bytes, len)
        };
        CString::new((*index).execute(request, payload)).map_or(ptr::null_mut(), CString::into_raw)
    }))
    .unwrap_or(ptr::null_mut())
}

#[no_mangle]
pub unsafe extern "C" fn oh_string_free(result: *mut c_char) {
    if !result.is_null() {
        drop(CString::from_raw(result));
    }
}

#[no_mangle]
pub unsafe extern "C" fn oh_index_free(index: *mut PatientIndex) {
    if !index.is_null() {
        drop(Box::from_raw(index));
    }
}

use openhealth_imaging::Imaging;

#[no_mangle]
pub extern "C" fn oh_imaging_new() -> *mut Imaging {
    Box::into_raw(Box::new(Imaging::new()))
}

#[no_mangle]
pub unsafe extern "C" fn oh_imaging_free(handle: *mut Imaging) {
    if !handle.is_null() {
        drop(Box::from_raw(handle));
    }
}

#[no_mangle]
pub unsafe extern "C" fn oh_imaging_execute(
    handle: *mut Imaging,
    command: *const c_char,
    bytes: *const u8,
    len: usize,
    out_len: *mut usize,
    error: *mut *mut c_char,
) -> *mut u8 {
    if handle.is_null()
        || command.is_null()
        || out_len.is_null()
        || error.is_null()
        || (len != 0 && bytes.is_null())
        || len > isize::MAX as usize
    {
        return ptr::null_mut();
    }
    *out_len = 0;
    *error = ptr::null_mut();
    catch_unwind(AssertUnwindSafe(|| {
        let Ok(request) = CStr::from_ptr(command).to_str() else {
            return ptr::null_mut();
        };
        let data = if len == 0 {
            &[]
        } else {
            slice::from_raw_parts(bytes, len)
        };
        match (*handle).execute(request, data) {
            Ok(v) => {
                *out_len = v.len();
                Box::into_raw(v.into_boxed_slice()) as *mut u8
            }
            Err(code) => {
                *error = CString::new(code).map_or(ptr::null_mut(), CString::into_raw);
                ptr::null_mut()
            }
        }
    }))
    .unwrap_or(ptr::null_mut())
}

#[no_mangle]
pub unsafe extern "C" fn oh_buffer_free(data: *mut u8, len: usize) {
    if !data.is_null() {
        drop(Box::from_raw(ptr::slice_from_raw_parts_mut(data, len)))
    }
}
