use vize_l2::component::Exec;

use super::JsxRefusal;
use super::tests::lower;

#[test]
fn component_children_retain_functions_and_original_property_sequences() {
    assert_eq!(
        lower(
            "import Card from './c';\nconst A = <Card>{a ? <i /> : <b />}</Card>;",
            Exec::ReRender
        )
        .as_deref(),
        Ok("ops=5 <C:value(Card)> if[ a? <i> else: <b> ] ")
    );
    assert_eq!(
        lower(
            "import Card from './c';\nconst A = <Card>\n  {(item) => <li>{item}</li>}\n</Card>;",
            Exec::ReRender
        )
        .as_deref(),
        Ok("ops=5 <C:value(Card)> default[(item) => <li>{item}</li>: <li> {item} ] ")
    );
    assert_eq!(
        lower(
            "const A = <Card>{{ header: () => <h1>T</h1>, 'footer': (p) => <><i>{p}</i><b /></>, body() { return ok ? <i /> : <b />; } }}</Card>;",
            Exec::ReRender
        ).as_deref(),
        Ok("ops=9 <C:Card> properties[{ header: () => <h1>T</h1>, 'footer': (p) => <><i>{p}</i><b /></>, body() { return ok ? <i /> : <b />; } }: <h1> \"T\" <i> {p} <b> <i> <b> ] ")
    );
    for (source, expected) in [
        (
            "const A = <Card>{(a, b) => <i />}</Card>;",
            "ops=3 <C:Card> default[(a, b) => <i />: <i> ] ",
        ),
        (
            "const A = <Card>{(...xs) => <i />}</Card>;",
            "ops=3 <C:Card> default[(...xs) => <i />: <i> ] ",
        ),
        (
            "const A = <Card>{() => { const x = 1; return <i />; }}</Card>;",
            "ops=3 <C:Card> default[() => { const x = 1; return <i />; }: <i> ] ",
        ),
        (
            "const A = <Card>{() => { return; }}</Card>;",
            "ops=2 <C:Card> default[() => { return; }: ] ",
        ),
        (
            "const A = <Card>{{ ...rest }}</Card>;",
            "ops=2 <C:Card> properties[{ ...rest }: ] ",
        ),
        (
            "const A = <Card>{{ header }}</Card>;",
            "ops=2 <C:Card> properties[{ header }: ] ",
        ),
        (
            "const A = <Card>{{ [key]: () => <i /> }}</Card>;",
            "ops=3 <C:Card> properties[{ [key]: () => <i /> }: <i> ] ",
        ),
        (
            "const A = <Card>{{ 1: () => <i /> }}</Card>;",
            "ops=3 <C:Card> properties[{ 1: () => <i /> }: <i> ] ",
        ),
    ] {
        assert_eq!(
            lower(source, Exec::ReRender).as_deref(),
            Ok(expected),
            "{source}"
        );
    }
    assert_eq!(
        lower("const A = <Card>{() => 'x'}</Card>;", Exec::ReRender).as_deref(),
        Ok("ops=2 <C:Card> default[() => 'x': ] ")
    );
    assert_eq!(
        lower("const A = <Card>{() => a || <i />}</Card>;", Exec::ReRender).as_deref(),
        Ok("ops=3 <C:Card> default[() => a || <i />: <i> ] ")
    );
    assert_eq!(
        lower("const A = <Card>{x}</Card>;", Exec::ReRender).as_deref(),
        Ok("ops=2 <C:Card> {x} ")
    );
}

#[test]
fn selected_slots_follow_props_and_children_without_extracting_inline_objects() {
    for (source, expected) in [
        (
            "const A = <Card v-slots={slots} title=\"t\" x={1}>text</Card>;",
            "ops=4 <C:Card :x slots=slots> \"text\" ",
        ),
        (
            "const A = <Card vSlots={(own.slots)} />;",
            "ops=2 <C:Card slots=own.slots> ",
        ),
        (
            "const A = <Card v-slots={{ header: (p) => <h1>{p}</h1> }}>text</Card>;",
            "ops=5 <C:Card> \"text\" properties[{ header: (p) => <h1>{p}</h1> }: <h1> {p} ] ",
        ),
        (
            "const A = <Card v-slots={s} vSlots={t} />;",
            "ops=2 <C:Card slots=t> ",
        ),
        ("const A = <Card v-slots />;", "ops=1 <C:Card> "),
        (
            "const A = <Card v-slots={{ ...s }} />;",
            "ops=2 <C:Card> properties[{ ...s }: ] ",
        ),
        (
            "const A = <Card v-slots={{ a: s.a }} />;",
            "ops=2 <C:Card> properties[{ a: s.a }: ] ",
        ),
    ] {
        assert_eq!(
            lower(source, Exec::ReRender).as_deref(),
            Ok(expected),
            "{source}"
        );
    }
    for source in [
        "const A = <Card v-slots={() => <i />} />;",
        "const A = <Card v-slots={1} />;",
        "const A = <Card v-slots={[s]} />;",
        "const A = <Card v-slots={make(<i />)} />;",
        "const A = <x-card v-slots={s} />;",
    ] {
        assert_eq!(
            lower(source, Exec::ReRender),
            Err(JsxRefusal::Attribute),
            "{source}"
        );
    }
}
