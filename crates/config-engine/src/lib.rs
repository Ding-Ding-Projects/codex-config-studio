use serde::{Deserialize, Serialize};
use serde_json::Value as JsonValue;
use std::str::FromStr;
use toml_edit::{Array, ArrayOfTables, DocumentMut, Formatted, InlineTable, Item, Table, Value};
use wasm_bindgen::prelude::*;

const MAX_SOURCE_BYTES: usize = 5 * 1024 * 1024;
const MAX_COMMANDS: usize = 1_000;
const MAX_PATH_SEGMENTS: usize = 128;

#[derive(Debug, Deserialize)]
#[serde(rename_all = "kebab-case", tag = "type")]
enum Command {
    Add {
        path: String,
        value: JsonValue,
        #[serde(default, rename = "valueType")]
        value_type: Option<String>,
    },
    Change {
        path: String,
        value: JsonValue,
        #[serde(default, rename = "valueType")]
        value_type: Option<String>,
    },
    Remove { path: String },
    Reset { path: String },
    Rename { path: String, #[serde(rename = "nextKey")] next_key: String },
    Duplicate { path: String, #[serde(default, rename = "nextKey")] next_key: Option<String> },
    EditComment { path: String, comment: String },
}

#[derive(Debug, Serialize)]
struct ParseResult {
    semantic: JsonValue,
    line_ending: &'static str,
    source_byte_length: usize,
    untouched_round_trip: bool,
}

#[derive(Clone, Debug)]
enum Segment {
    Key(String),
    Index(usize),
}

fn js_error(message: impl Into<String>) -> JsValue {
    js_sys::Error::new(&message.into()).into()
}

fn validate_source(source: &str) -> Result<(), String> {
    if source.len() > MAX_SOURCE_BYTES {
        return Err(format!("TOML source exceeds {MAX_SOURCE_BYTES} bytes"));
    }
    if source.contains('\0') {
        return Err("TOML source contains a NUL character".to_string());
    }
    Ok(())
}

fn line_ending(source: &str) -> &'static str {
    let has_crlf = source.contains("\r\n");
    let without_crlf = source.replace("\r\n", "");
    let has_lf = without_crlf.contains('\n');
    match (has_crlf, has_lf) {
        (true, true) => "mixed",
        (true, false) => "crlf",
        (false, true) => "lf",
        (false, false) => "none",
    }
}

fn restore_line_endings(source: &str, output: String) -> String {
    match line_ending(source) {
        "crlf" => output.replace("\r\n", "\n").replace('\n', "\r\n"),
        "lf" => output.replace("\r\n", "\n").replace('\r', "\n"),
        _ => output,
    }
}

fn parse_pointer(path: &str) -> Result<Vec<Segment>, String> {
    if path.is_empty() || path == "/" {
        return Err("a concrete JSON Pointer path is required".to_string());
    }
    if !path.starts_with('/') {
        return Err("command paths must use JSON Pointer syntax".to_string());
    }
    let raw = path
        .split('/')
        .skip(1)
        .map(|part| part.replace("~1", "/").replace("~0", "~"))
        .collect::<Vec<_>>();
    if raw.len() > MAX_PATH_SEGMENTS {
        return Err(format!("command path exceeds {MAX_PATH_SEGMENTS} segments"));
    }
    if raw.iter().any(|part| part.is_empty() || part.len() > 1_024) {
        return Err("command path contains an empty or oversized segment".to_string());
    }
    Ok(raw
        .into_iter()
        .map(|part| part.parse::<usize>().map(Segment::Index).unwrap_or(Segment::Key(part)))
        .collect())
}

fn formatted_value(value: &JsonValue, value_type: Option<&str>) -> Result<Value, String> {
    match value {
        JsonValue::Bool(value) => Ok(Value::Boolean(Formatted::new(*value))),
        JsonValue::Number(value) => {
            if let Some(integer) = value.as_i64() {
                Ok(Value::Integer(Formatted::new(integer)))
            } else if let Some(float) = value.as_f64() {
                Ok(Value::Float(Formatted::new(float)))
            } else {
                Err("number is outside TOML range".to_string())
            }
        }
        JsonValue::String(value) => match value_type {
            Some("date") | Some("time") | Some("date-time") => toml_edit::Datetime::from_str(value)
                .map(|value| Value::Datetime(Formatted::new(value)))
                .map_err(|error| format!("invalid TOML date/time: {error}")),
            _ => Ok(Value::String(Formatted::new(value.clone()))),
        },
        JsonValue::Array(values) => {
            let mut array = Array::new();
            for value in values {
                array.push(formatted_value(value, None)?);
            }
            Ok(Value::Array(array))
        }
        JsonValue::Object(values) => {
            let mut table = InlineTable::new();
            for (key, value) in values {
                table.insert(key, formatted_value(value, None)?);
            }
            Ok(Value::InlineTable(table))
        }
        JsonValue::Null => Err("TOML has no null value".to_string()),
    }
}

fn item_from_json(value: &JsonValue, value_type: Option<&str>) -> Result<Item, String> {
    if let JsonValue::Object(values) = value {
        let mut table = Table::new();
        for (key, value) in values {
            table.insert(key, item_from_json(value, None)?);
        }
        return Ok(Item::Table(table));
    }
    if let JsonValue::Array(values) = value {
        if values.iter().all(|value| value.is_object()) && !values.is_empty() {
            let mut tables = ArrayOfTables::new();
            for value in values {
                let JsonValue::Object(entries) = value else { unreachable!() };
                let mut table = Table::new();
                for (key, value) in entries {
                    table.insert(key, item_from_json(value, None)?);
                }
                tables.push(table);
            }
            return Ok(Item::ArrayOfTables(tables));
        }
    }
    Ok(Item::Value(formatted_value(value, value_type)?))
}

fn set_in_table(table: &mut Table, segments: &[Segment], value: Item) -> Result<(), String> {
    let Some(first) = segments.first() else { return Err("empty command path".to_string()) };
    let Segment::Key(key) = first else { return Err("a table path must start with a key".to_string()) };
    if segments.len() == 1 {
        table.insert(key, value);
        return Ok(());
    }
    if !table.contains_key(key) {
        table.insert(key, Item::Table(Table::new()));
    }
    set_in_item(table.get_mut(key).expect("inserted item"), &segments[1..], value)
}

fn set_in_item(item: &mut Item, segments: &[Segment], value: Item) -> Result<(), String> {
    let Some(first) = segments.first() else { return Err("empty nested command path".to_string()) };
    match item {
        Item::Table(table) => set_in_table(table, segments, value),
        Item::ArrayOfTables(tables) => {
            let Segment::Index(index) = first else { return Err("array-of-tables path requires an index".to_string()) };
            let table = tables.get_mut(*index).ok_or_else(|| format!("array index {index} does not exist"))?;
            if segments.len() == 1 {
                let Item::Table(replacement) = value else { return Err("array-of-tables entries must be tables".to_string()) };
                *table = replacement;
                Ok(())
            } else {
                set_in_table(table, &segments[1..], value)
            }
        }
        Item::Value(Value::InlineTable(table)) => {
            let Segment::Key(key) = first else { return Err("inline table path requires a key".to_string()) };
            if segments.len() == 1 {
                let Item::Value(value) = value else { return Err("inline table values must be TOML values".to_string()) };
                table.insert(key, value);
                Ok(())
            } else {
                let child = table.get_mut(key).ok_or_else(|| format!("inline table key {key} does not exist"))?;
                set_in_value(child, &segments[1..], value)
            }
        }
        Item::Value(value_item) => set_in_value(value_item, segments, value),
        Item::None => Err("cannot edit a missing TOML item".to_string()),
    }
}

fn set_in_value(current: &mut Value, segments: &[Segment], value: Item) -> Result<(), String> {
    match current {
        Value::Array(array) => {
            let Segment::Index(index) = segments[0] else { return Err("array path requires an index".to_string()) };
            if segments.len() == 1 {
                let Item::Value(replacement) = value else { return Err("array entries must be TOML values".to_string()) };
                let slot = array.get_mut(index).ok_or_else(|| format!("array index {index} does not exist"))?;
                *slot = replacement;
                Ok(())
            } else {
                let slot = array.get_mut(index).ok_or_else(|| format!("array index {index} does not exist"))?;
                set_in_value(slot, &segments[1..], value)
            }
        }
        Value::InlineTable(table) => {
            let Segment::Key(key) = &segments[0] else { return Err("inline table path requires a key".to_string()) };
            if segments.len() == 1 {
                let Item::Value(replacement) = value else { return Err("inline table entries must be TOML values".to_string()) };
                table.insert(key, replacement);
                Ok(())
            } else {
                let slot = table.get_mut(key).ok_or_else(|| format!("inline table key {key} does not exist"))?;
                set_in_value(slot, &segments[1..], value)
            }
        }
        _ => Err("cannot descend through a scalar TOML value".to_string()),
    }
}

fn remove_in_table(table: &mut Table, segments: &[Segment]) -> Result<Item, String> {
    let Some(first) = segments.first() else { return Err("empty remove path".to_string()) };
    let Segment::Key(key) = first else { return Err("table remove path requires a key".to_string()) };
    if segments.len() == 1 {
        return table.remove(key).ok_or_else(|| format!("key {key} does not exist"));
    }
    remove_in_item(table.get_mut(key).ok_or_else(|| format!("key {key} does not exist"))?, &segments[1..])
}

fn remove_in_item(item: &mut Item, segments: &[Segment]) -> Result<Item, String> {
    match item {
        Item::Table(table) => remove_in_table(table, segments),
        Item::ArrayOfTables(tables) => {
            let Segment::Index(index) = segments[0] else { return Err("array-of-tables remove path requires an index".to_string()) };
            if segments.len() == 1 {
                if index >= tables.len() { return Err(format!("array index {index} does not exist")); }
                return Ok(Item::Table(tables.remove(index)));
            }
            remove_in_table(tables.get_mut(index).ok_or_else(|| format!("array index {index} does not exist"))?, &segments[1..])
        }
        Item::Value(Value::InlineTable(table)) => {
            let Segment::Key(key) = &segments[0] else { return Err("inline table remove path requires a key".to_string()) };
            if segments.len() == 1 {
                return table.remove(key).map(Item::Value).ok_or_else(|| format!("key {key} does not exist"));
            }
            let value = table.get_mut(key).ok_or_else(|| format!("key {key} does not exist"))?;
            remove_in_value(value, &segments[1..]).map(Item::Value)
        }
        Item::Value(value) => remove_in_value(value, segments).map(Item::Value),
        Item::None => Err("cannot remove a missing TOML item".to_string()),
    }
}

fn remove_in_value(value: &mut Value, segments: &[Segment]) -> Result<Value, String> {
    match value {
        Value::Array(array) => {
            let Segment::Index(index) = segments[0] else { return Err("array remove path requires an index".to_string()) };
            if segments.len() != 1 { return Err("nested array removal requires an inline table".to_string()); }
            if index >= array.len() { return Err(format!("array index {index} does not exist")); }
            Ok(array.remove(index))
        }
        Value::InlineTable(table) => {
            let Segment::Key(key) = &segments[0] else { return Err("inline table remove path requires a key".to_string()) };
            if segments.len() == 1 {
                table.remove(key).ok_or_else(|| format!("key {key} does not exist"))
            } else {
                let child = table.get_mut(key).ok_or_else(|| format!("key {key} does not exist"))?;
                remove_in_value(child, &segments[1..])
            }
        }
        _ => Err("cannot remove below a scalar TOML value".to_string()),
    }
}

fn edit_comment_in_table(table: &mut Table, segments: &[Segment], comment: &str) -> Result<(), String> {
    let Segment::Key(key) = &segments[0] else { return Err("comment path requires a table key".to_string()) };
    let item = table.get_mut(key).ok_or_else(|| format!("key {key} does not exist"))?;
    if segments.len() == 1 {
        let suffix = if comment.trim().is_empty() { String::new() } else { format!(" # {}", comment.trim()) };
        match item {
            Item::Value(value) => value.decor_mut().set_suffix(suffix),
            Item::Table(value) => value.decor_mut().set_suffix(suffix),
            _ => return Err("this TOML item has no directly editable comment decoration".to_string()),
        }
        return Ok(());
    }
    match item {
        Item::Table(child) => edit_comment_in_table(child, &segments[1..], comment),
        Item::ArrayOfTables(tables) => {
            let Segment::Index(index) = segments[1] else { return Err("array-of-tables comment path requires an index".to_string()) };
            let child = tables.get_mut(index).ok_or_else(|| format!("array index {index} does not exist"))?;
            edit_comment_in_table(child, &segments[2..], comment)
        }
        _ => Err("comments can be edited on concrete table-backed values".to_string()),
    }
}

fn apply(source: &str, commands: Vec<Command>) -> Result<String, String> {
    validate_source(source)?;
    if commands.len() > MAX_COMMANDS {
        return Err(format!("transaction exceeds {MAX_COMMANDS} commands"));
    }
    if commands.is_empty() {
        return Ok(source.to_string());
    }
    let mut document = source.parse::<DocumentMut>().map_err(|error| error.to_string())?;
    for command in commands {
        match command {
            Command::Add { path, value, value_type } | Command::Change { path, value, value_type } => {
                let segments = parse_pointer(&path)?;
                let item = item_from_json(&value, value_type.as_deref())?;
                set_in_table(document.as_table_mut(), &segments, item)?;
            }
            Command::Remove { path } | Command::Reset { path } => {
                let segments = parse_pointer(&path)?;
                let _ = remove_in_table(document.as_table_mut(), &segments)?;
            }
            Command::Rename { path, next_key } => {
                if next_key.is_empty() || next_key.len() > 1_024 { return Err("replacement key is empty or oversized".to_string()); }
                let mut segments = parse_pointer(&path)?;
                let Some(Segment::Key(_old_key)) = segments.last() else { return Err("only table keys can be renamed".to_string()) };
                let removed = remove_in_table(document.as_table_mut(), &segments)?;
                *segments.last_mut().expect("non-empty") = Segment::Key(next_key);
                set_in_table(document.as_table_mut(), &segments, removed)?;
            }
            Command::Duplicate { path, next_key } => {
                let mut segments = parse_pointer(&path)?;
                let removed = remove_in_table(document.as_table_mut(), &segments)?;
                set_in_table(document.as_table_mut(), &segments, removed.clone())?;
                let Some(Segment::Key(key)) = segments.last_mut() else { return Err("array duplication is not yet supported".to_string()) };
                *key = next_key.unwrap_or_else(|| format!("{key}_copy"));
                set_in_table(document.as_table_mut(), &segments, removed)?;
            }
            Command::EditComment { path, comment } => {
                if comment.len() > 65_536 { return Err("comment is oversized".to_string()); }
                let segments = parse_pointer(&path)?;
                edit_comment_in_table(document.as_table_mut(), &segments, &comment)?;
            }
        }
    }
    let output = restore_line_endings(source, document.to_string());
    output.parse::<DocumentMut>().map_err(|error| format!("post-edit parse failed: {error}"))?;
    Ok(output)
}

#[wasm_bindgen]
pub fn parse_document(source: &str) -> Result<JsValue, JsValue> {
    validate_source(source).map_err(js_error)?;
    let document = source.parse::<DocumentMut>().map_err(|error| js_error(error.to_string()))?;
    let semantic: JsonValue = toml_edit::de::from_str(source).map_err(|error| js_error(error.to_string()))?;
    let serializer = serde_wasm_bindgen::Serializer::json_compatible();
    ParseResult {
        semantic,
        line_ending: line_ending(source),
        source_byte_length: source.len(),
        untouched_round_trip: document.to_string() == source,
    }.serialize(&serializer).map_err(|error| js_error(error.to_string()))
}

#[wasm_bindgen]
pub fn apply_commands(source: &str, commands: JsValue) -> Result<String, JsValue> {
    let commands: Vec<Command> = serde_wasm_bindgen::from_value(commands).map_err(|error| js_error(error.to_string()))?;
    apply(source, commands).map_err(js_error)
}

#[cfg(test)]
mod tests {
    use super::*;
    use pretty_assertions::assert_eq;

    fn command(json: &str) -> Vec<Command> {
        serde_json::from_str(json).expect("valid command fixture")
    }

    #[test]
    fn untouched_bytes_round_trip() {
        let source = "# leading\r\nmodel = 'gpt-test' # keep\r\n\r\n[features]\r\nmulti_agent = true\r\n";
        assert_eq!(apply(source, vec![]).unwrap(), source);
    }

    #[test]
    fn scalar_change_preserves_unrelated_comments_and_crlf() {
        let source = "# leading\r\nmodel = 'gpt-test' # keep\r\n\r\n[features]\r\nmulti_agent = true\r\n";
        let output = apply(source, command(r#"[{"type":"change","path":"/features/multi_agent","value":false,"valueType":"boolean"}]"#)).unwrap();
        assert!(output.contains("# leading\r\n"));
        assert!(output.contains("model = 'gpt-test' # keep\r\n"));
        assert!(output.contains("multi_agent = false"));
    }

    #[test]
    fn unknown_nested_key_can_be_added_and_removed() {
        let source = "[future]\nknown = 1\n";
        let added = apply(source, command(r#"[{"type":"add","path":"/future/unknown","value":[1,2,3],"valueType":"array"}]"#)).unwrap();
        assert!(added.contains("unknown = [1, 2, 3]"));
        let removed = apply(&added, command(r#"[{"type":"remove","path":"/future/unknown"}]"#)).unwrap();
        assert!(!removed.contains("unknown"));
        assert!(removed.contains("known = 1"));
    }

    #[test]
    fn post_edit_document_reparses() {
        let source = "value = 1\n";
        let output = apply(source, command(r#"[{"type":"change","path":"/value","value":2,"valueType":"integer"}]"#)).unwrap();
        output.parse::<DocumentMut>().unwrap();
    }

    #[test]
    fn semantic_projection_contains_nested_values() {
        let source = "model = \"gpt\"\n[features]\nmulti_agent = true\n";
        let semantic: JsonValue = toml_edit::de::from_str(source).unwrap();
        assert_eq!(semantic["model"], JsonValue::String("gpt".to_string()));
        assert_eq!(semantic["features"]["multi_agent"], JsonValue::Bool(true));
    }
}
