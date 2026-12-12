use crate::unity::endian_reader::EndianReader;
use crate::unity::serialized_file::{ObjectInfo, SerializedFile};
use crate::unity::type_tree::TypeTreeNode;
use base64::Engine;
use serde_json::{Value, json};
use std::io;

pub fn read_object(file: &SerializedFile, obj: &ObjectInfo) -> Result<Value, io::Error> {
    read_object_as(file, obj, false)
}

/// `read_object` with a non-finite float kept as `"inf"`, `"-inf"` or `"nan"` in place of null.
pub fn read_object_signed(file: &SerializedFile, obj: &ObjectInfo) -> Result<Value, io::Error> {
    read_object_as(file, obj, true)
}

fn read_object_as(
    file: &SerializedFile,
    obj: &ObjectInfo,
    signed: bool,
) -> Result<Value, io::Error> {
    let mut r = EndianReader::new(&file.data, file.big_endian);
    r.signed = signed;
    r.set_position(obj.byte_start as usize);
    let type_tree = file.types[obj.type_index]
        .type_tree
        .as_ref()
        .ok_or_else(|| io::Error::new(io::ErrorKind::InvalidData, "no type tree"))?;
    read_value(&mut r, type_tree)
}

pub fn read_value(r: &mut EndianReader, node: &TypeTreeNode) -> Result<Value, io::Error> {
    let val = match node.type_name.as_str() {
        "bool" => Value::Bool(r.read_bool()?),
        "SInt8" | "char" => Value::Number(r.read_i8()?.into()),
        "UInt8" => Value::Number(r.read_u8()?.into()),
        "SInt16" | "short" => Value::Number(r.read_i16()?.into()),
        "UInt16" | "unsigned short" => Value::Number(r.read_u16()?.into()),
        "SInt32" | "int" => Value::Number(r.read_i32()?.into()),
        "UInt32" | "unsigned int" | "Type*" => Value::Number(r.read_u32()?.into()),
        "SInt64" | "long long" => Value::Number(r.read_i64()?.into()),
        "UInt64" | "unsigned long long" | "FileSize" => {
            let v = r.read_u64()?;
            if v > i64::MAX as u64 {
                Value::String(v.to_string())
            } else {
                Value::Number((v as i64).into())
            }
        }
        "float" => {
            let x = r.read_f32()?;
            if x.is_finite() || !r.signed {
                json!(x)
            } else if x.is_nan() {
                json!("nan")
            } else if x > 0.0 {
                json!("inf")
            } else {
                json!("-inf")
            }
        }
        "double" => json!(r.read_f64()?),
        "string" => {
            let len = r.read_i32()?;
            if len < 0 {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("negative string length: {len}"),
                ));
            }
            let bytes = r.read_bytes(len as usize)?;
            r.align(4);
            // If valid UTF-8, store as string; otherwise store as base64
            match String::from_utf8(bytes.clone()) {
                Ok(s) => Value::String(s),
                Err(_) => Value::String(format!(
                    "base64:{}",
                    base64::engine::general_purpose::STANDARD.encode(&bytes)
                )),
            }
        }
        "TypelessData" => {
            let size = r.read_i32()?;
            if size < 0 {
                return Err(io::Error::new(
                    io::ErrorKind::InvalidData,
                    format!("negative TypelessData size: {size}"),
                ));
            }
            let bytes = r.read_bytes(size as usize)?;
            r.align(4);
            Value::String(base64::engine::general_purpose::STANDARD.encode(&bytes))
        }
        _ if !node.children.is_empty() && node.children[0].type_name == "Array" => {
            // This is a container with an Array child (e.g., vector, set, etc.)
            read_array(r, &node.children[0])?
        }
        _ => {
            // Struct: read each child into a JSON object
            let mut map = serde_json::Map::new();
            for child in &node.children {
                map.insert(child.name.clone(), read_value(r, child)?);
            }
            Value::Object(map)
        }
    };

    // Post-read alignment
    if node.meta_flag & 0x4000 != 0 {
        r.align(4);
    }

    Ok(val)
}

fn read_array(r: &mut EndianReader, array_node: &TypeTreeNode) -> Result<Value, io::Error> {
    // array_node.children[0] = "size" (int), children[1] = element type
    let size = r.read_i32()?;
    if size < 0 {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!("negative array size: {size}"),
        ));
    }
    let size = size as usize;
    let element_node = &array_node.children[1];

    // Bound the element count against the bytes left in this object. Every array
    // element reads at least one byte, so a well-formed array of `size` elements
    // needs at least `size` bytes remaining. If the declared count exceeds what's
    // left, the type-tree was misread and `size` is garbage — reject it now.
    //
    // Without this, a bogus count (hundreds of millions) over an element type
    // that happens to read zero bytes — e.g. an empty struct node, `read_value`'s
    // struct fallback above — drives the loop to push that many `serde_json::Value`
    // nodes with no EOF to stop it, allocating ~10 GB and OOM-killing the process.
    // The self-limiting "fails on EOF if data is short" assumption below only holds
    // when each element actually consumes input; this guard covers when it doesn't.
    if size > r.remaining() {
        return Err(io::Error::new(
            io::ErrorKind::InvalidData,
            format!(
                "array size {size} exceeds {} remaining bytes (misread type-tree)",
                r.remaining()
            ),
        ));
    }

    // Cap initial capacity to avoid huge allocations when size is valid but large;
    // the loop will still read exactly `size` elements (failing on EOF if data is short).
    const MAX_INITIAL_CAP: usize = 1024;

    // Check if this is a map (element type is "pair")
    let result = if element_node.type_name == "pair" {
        let mut map = serde_json::Map::with_capacity(size.min(MAX_INITIAL_CAP));
        for _ in 0..size {
            let key = read_value(r, &element_node.children[0])?;
            let val = read_value(r, &element_node.children[1])?;
            let key_str = match key {
                Value::String(s) => s,
                other => other.to_string(),
            };
            map.insert(key_str, val);
        }
        Value::Object(map)
    } else {
        let mut arr = Vec::with_capacity(size.min(MAX_INITIAL_CAP));
        for _ in 0..size {
            arr.push(read_value(r, element_node)?);
        }
        Value::Array(arr)
    };

    // Unity's `kAlignBytes` (0x4000) flag for an array lives on the inner `Array`
    // node, not on the outer container (vector/set/...). It means "align to 4
    // after the whole array". Applying it here is required for arrays of packed
    // primitives whose byte length isn't a multiple of 4 (e.g. an odd-length
    // `m_IndexBuffer`); omitting it leaves the reader misaligned and corrupts
    // every subsequent field. align(4) on an already-aligned position is a no-op,
    // so this never over-shifts arrays that were already aligned.
    if array_node.meta_flag & 0x4000 != 0 {
        r.align(4);
    }

    Ok(result)
}
