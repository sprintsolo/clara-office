//! Modified by clara-office: this file is not in GenOffice.
//!
//! IronCalc 0.9.1 takes only names of letters, digits, `_` and `.` that begin
//! with an ASCII letter or `_` (`is_valid_a1_identifier`), so a formula with
//! a Korean name doesn't parse. Excel takes a letter of any script.

use std::collections::HashMap;
use std::collections::hash_map::DefaultHasher;
use std::fs::File;
use std::hash::{Hash, Hasher};
use std::sync::Arc;

use ironcalc::base::Model;
use ironcalc::base::expressions::parser::Node;
use ironcalc::base::types::Workbook;
use quick_xml::Writer;
use quick_xml::events::{BytesStart, BytesText, Event};
use zip::ZipArchive;

use crate::SidecarError;
use crate::archive::canonical_entry_name;
use crate::xml_util::{attribute_value, decode_cdata, decode_text, general_ref_text, xml_reader};

const PREFIX: &str = "_genoffice_";
const WORKBOOK_PART: &str = "xl/workbook.xml";
const WORKSHEET_FOLDER: &str = "xl/worksheets/";

/// By the lowercase name, as names are compared without regard to case.
type Names = HashMap<String, String>;

fn names_in_need(names: impl IntoIterator<Item = String>) -> Names {
    names
        .into_iter()
        .filter(|name| {
            !name.starts_with(|first: char| first.is_ascii_alphabetic() || first == '_')
                || name
                    .contains(|char: char| !(char.is_alphanumeric() || matches!(char, '_' | '.')))
        })
        .map(|name| (name.to_lowercase(), name))
        .collect()
}

fn alias_of(lowercase_name: &str) -> String {
    let mut hasher = DefaultHasher::new();
    lowercase_name.hash(&mut hasher);
    format!("{PREFIX}{:x}", hasher.finish())
}

pub(crate) fn parts_with_aliases(
    archive: &mut ZipArchive<File>,
) -> Result<HashMap<usize, String>, SidecarError> {
    let mut parts = HashMap::new();
    let mut worksheets = Vec::new();
    let mut names = Names::new();
    for index in 0..archive.len() {
        let name = archive.by_index_raw(index)?.name()?.to_string();
        let Some(name) = canonical_entry_name(&name) else {
            continue;
        };
        if name == WORKBOOK_PART {
            names = defined_names(archive.by_index(index)?)?;
            if names.is_empty() {
                return Ok(parts);
            }
            if let Some(xml) = with_aliases(archive.by_index(index)?, "definedName", &names)? {
                parts.insert(index, xml);
            }
        } else if name.starts_with(WORKSHEET_FOLDER) && name.ends_with(".xml") {
            worksheets.push(index);
        }
    }
    if names.is_empty() {
        return Ok(parts);
    }
    for index in worksheets {
        if let Some(xml) = with_aliases(archive.by_index(index)?, "f", &names)? {
            parts.insert(index, xml);
        }
    }
    Ok(parts)
}

fn defined_names(workbook: impl std::io::Read) -> Result<Names, SidecarError> {
    let mut reader = xml_reader(workbook)?;
    let mut buffer = Vec::new();
    let mut names = Vec::new();
    loop {
        match reader.read_event_into(&mut buffer)? {
            Event::Start(element) if element.local_name().as_ref() == "definedName" => {
                names.extend(attribute_value(&reader, &element, "name")?);
            }
            Event::Eof => return Ok(names_in_need(names)),
            _ => {}
        }
        buffer.clear();
    }
}

fn with_aliases(
    part: impl std::io::Read,
    formula_element: &str,
    names: &Names,
) -> Result<Option<String>, SidecarError> {
    let mut reader = xml_reader(part)?;
    let mut buffer = Vec::new();
    let mut writer = Writer::new(Vec::new());
    let mut formula: Option<(BytesStart<'static>, String)> = None;
    let mut changed = false;
    loop {
        let event = reader.read_event_into(&mut buffer)?;
        match (event, &mut formula) {
            (Event::Eof, _) => break,
            // The copy is UTF-8, whatever the part was.
            (Event::Decl(_), _) => {}
            (Event::Start(element), None) if element.local_name().as_ref() == formula_element => {
                formula = Some((element.into_owned(), String::new()));
            }
            (Event::Text(text), Some((_, formula))) => formula.push_str(&decode_text(&text)?),
            (Event::CData(text), Some((_, formula))) => formula.push_str(&decode_cdata(&text)?),
            (Event::GeneralRef(reference), Some((_, formula))) => {
                formula.push_str(&general_ref_text(&reference)?);
            }
            (Event::End(end), Some((start, text))) => {
                let aliased = alias_names(text, names);
                let own_alias = attribute_value(&reader, start, "name")?
                    .map(|name| name.to_lowercase())
                    .filter(|name| names.contains_key(name))
                    .map(|name| renamed(start, &alias_of(&name)))
                    .transpose()?;
                changed |= aliased.is_some() || own_alias.is_some();
                let text = aliased.as_deref().unwrap_or(text);
                // The model finds a name by what a parsed formula calls it, so
                // a definition stays beside the one with the alias.
                for start in [Some(start.clone()), own_alias].into_iter().flatten() {
                    writer.write_event(Event::Start(start))?;
                    writer.write_event(Event::Text(BytesText::new(text)))?;
                    writer.write_event(Event::End(end.clone()))?;
                }
                formula = None;
            }
            (event, _) => writer.write_event(event)?,
        }
        buffer.clear();
    }
    if !changed {
        return Ok(None);
    }
    String::from_utf8(writer.into_inner())
        .map(Some)
        .map_err(|error| SidecarError::Workbook(error.to_string()))
}

fn renamed(element: &BytesStart<'_>, name: &str) -> Result<BytesStart<'static>, SidecarError> {
    let mut copy = BytesStart::new(element.name().as_ref().to_owned());
    for attribute in element.attributes().with_checks(false) {
        let attribute = attribute.map_err(|error| SidecarError::Workbook(error.to_string()))?;
        if attribute.key.as_ref() == "name" {
            copy.push_attribute(("name", name));
        } else {
            copy.push_attribute(attribute);
        }
    }
    Ok(copy)
}

fn alias_names(formula: &str, names: &Names) -> Option<String> {
    let continues =
        |char: char| !char.is_whitespace() && !"+-*/^&=<>(),;:{}%@#!'\"[]$".contains(char);
    let mut out = String::with_capacity(formula.len());
    let mut rest = formula;
    let mut brackets = 0usize;
    let mut changed = false;
    while let Some(first) = rest.chars().next() {
        let length = match first {
            '\'' if brackets > 0 => {
                1 + rest[1..]
                    .chars()
                    .next()
                    .map_or(0, |escaped| escaped.len_utf8())
            }
            '"' | '\'' if brackets == 0 => rest[1..].find(first).map_or(rest.len(), |end| end + 2),
            _ if brackets == 0 && continues(first) => {
                rest.find(|char| !continues(char)).unwrap_or(rest.len())
            }
            _ => first.len_utf8(),
        };
        let (token, after) = rest.split_at(length);
        rest = after;
        match first {
            '[' => brackets += 1,
            ']' => brackets = brackets.saturating_sub(1),
            _ => {}
        }
        let name = token.to_lowercase();
        if brackets == 0
            && names.contains_key(&name)
            && !after.starts_with(['!', '(', '['])
            && !out.ends_with('!')
        {
            out.push_str(&alias_of(&name));
            changed = true;
        } else {
            out.push_str(token);
        }
    }
    changed.then_some(out)
}

fn names_in_model(model: &Model) -> Names {
    names_in_need(
        model
            .workbook
            .defined_names
            .iter()
            .map(|defined| defined.name.clone()),
    )
}

/// Enters a formula or a value, like `Model::set_user_input`. The aliases
/// stay in the model until `take_aliases_back`.
pub(crate) fn set_input(
    model: &mut Model,
    sheet: u32,
    row: i32,
    column: i32,
    input: &str,
) -> Result<(), String> {
    let names = names_in_model(model);
    let aliased = input
        .starts_with('=')
        .then(|| alias_names(input, &names))
        .flatten();
    model.set_user_input(
        sheet,
        row,
        column,
        aliased.unwrap_or_else(|| input.to_owned()),
    )
}

pub(crate) fn take_aliases_back(model: &mut Model) {
    let originals: HashMap<String, String> = names_in_model(model)
        .into_iter()
        .map(|(name, original)| {
            // IronCalc compares names in uppercase but keeps them in lowercase,
            // and `İ` is not the same after both.
            let is_found = name.to_uppercase() == original.to_uppercase();
            (alias_of(&name), if is_found { original } else { name })
        })
        .collect();
    if originals.is_empty() {
        return;
    }
    for (node, _) in model.parsed_formulas.iter_mut().flatten() {
        rename(Arc::make_mut(node), &originals);
    }
}

fn rename(node: &mut Node, originals: &HashMap<String, String>) {
    match node {
        Node::DefinedNameKind((name, ..)) => {
            if let Some(original) = originals.get(name) {
                name.clone_from(original);
            }
        }
        Node::OpRangeKind { left, right }
        | Node::OpConcatenateKind { left, right }
        | Node::OpSumKind { left, right, .. }
        | Node::OpProductKind { left, right, .. }
        | Node::OpPowerKind { left, right }
        | Node::CompareKind { left, right, .. } => {
            rename(left, originals);
            rename(right, originals);
        }
        Node::UnaryKind { right: child, .. }
        | Node::ImplicitIntersection { child, .. }
        | Node::SpillRangeOperator { child }
        | Node::LambdaDefKind { body: child, .. } => rename(child, originals),
        Node::FunctionKind { args, .. } | Node::NamedFunctionKind { args, .. } => {
            args.iter_mut().for_each(|arg| rename(arg, originals));
        }
        Node::LambdaCallKind { lambda, args } => {
            rename(lambda, originals);
            args.iter_mut().for_each(|arg| rename(arg, originals));
        }
        _ => {}
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn aliased(formula: &str) -> String {
        let names =
            names_in_need(["합계", "값", "売上・合.計", "Données", "Größe?"].map(String::from));
        alias_names(formula, &names).unwrap_or_else(|| formula.to_owned())
    }

    #[test]
    fn names_get_an_alias_wherever_a_formula_uses_them() {
        for (formula, name) in [
            ("SUM(@)", "합계"),
            ("@*2+A1:@", "売上・合.計"),
            ("-@%", "größe?"),
            (r#"표1[10" 합계]+@"#, "합계"),
            ("SUM(표1[매출값])+@", "값"),
        ] {
            assert_eq!(
                aliased(&formula.replace('@', name)),
                formula.replace('@', &alias_of(name))
            );
        }
    }

    #[test]
    fn whatever_else_has_the_same_letters_stays() {
        for formula in [
            r#"IF(A1="합계 ""합계""",'합계 표'!A1,'합계''합계'!B2)"#,
            "합계!A1+합계표+총합계+A합계",
            "표1[합계]+표1[[#Headers],['[합계]]+합계[열]",
            r#"표1[10" 합계]"#,
            "합계(1)",
            "\"끝나지 않은 합계",
            "SUM(Total)+Données2",
        ] {
            assert_eq!(aliased(formula), formula);
        }
    }
}
