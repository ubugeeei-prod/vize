use serde::Serialize;

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Lane {
    Jsx,
    Tsx,
    Tsrx,
    PreparedTsrx,
}

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Registry {
    Default,
    Mixed,
}

#[derive(Clone, Copy, Serialize, PartialEq, Eq)]
#[serde(rename_all = "kebab-case")]
pub enum Shape {
    Positive,
    RefusedRoot,
    Zero,
    Syntax,
    RefusedRegion,
}

#[derive(Clone, Serialize)]
pub struct Case {
    pub id: String,
    pub lane: Lane,
    pub registry: Registry,
    pub shape: Shape,
    pub rows: usize,
    pub iterations: usize,
    pub warmups: usize,
}

impl Case {
    pub fn filename(&self) -> &'static str {
        match self.lane {
            Lane::Jsx => "Observer.jsx",
            Lane::Tsx => "Observer.tsx",
            Lane::Tsrx | Lane::PreparedTsrx => "Observer.tsrx",
        }
    }

    pub fn source(&self) -> String {
        if self.shape == Shape::Zero {
            return if self.registry == Registry::Default {
                String::new()
            } else {
                "/* 雪😀 */\r\nexport const value = 1;\r\n".into()
            };
        }
        if self.shape == Shape::Syntax {
            return "/* 雪😀 */\r\nconst broken = ;\r\n".into();
        }
        if self.shape == Shape::RefusedRegion {
            return "/* 雪😀 */\r\nexport function Refused() @{ <div> @try { <img src=\"/x.png\"/> } @catch (error) { <img src=\"/y.png\"/> } </div> }\r\n".into();
        }
        let mut source = String::from("/* 雪😀 */\r\n");
        for row in 0..self.rows {
            let extra = if self.shape == Shape::RefusedRoot {
                " v-show"
            } else {
                ""
            };
            match self.lane {
                Lane::Jsx | Lane::Tsx => source.push_str(&format!(
                    "const C{row:04} = () => <img src=\"/asset-{row:04}.png\"{extra}/>;\r\n"
                )),
                Lane::Tsrx | Lane::PreparedTsrx => source.push_str(&format!(
                    "export function C{row:04}() @{{ <img src=\"/asset-{row:04}.png\"/> }}\r\n"
                )),
            }
        }
        source
    }
}

pub fn catalog() -> Vec<Case> {
    let mut cases = Vec::new();
    let mut add = |registry, lane, shape, rows| {
        let registry_name = match registry {
            Registry::Default => "default",
            Registry::Mixed => "mixed",
        };
        let lane_name = match lane {
            Lane::Jsx => "jsx",
            Lane::Tsx => "tsx",
            Lane::Tsrx => "tsrx",
            Lane::PreparedTsrx => "prepared-tsrx",
        };
        let shape_name = match shape {
            Shape::Positive => "positive",
            Shape::RefusedRoot => "refused-root",
            Shape::Zero => "zero",
            Shape::Syntax => "syntax",
            Shape::RefusedRegion => "refused-region",
        };
        cases.push(Case {
            id: format!("{registry_name}-{lane_name}-{shape_name}-{rows}"),
            lane,
            registry,
            shape,
            rows,
            iterations: match rows {
                0 | 1 => 64,
                16 => 8,
                128 => 1,
                _ => panic!("unregistered observer size"),
            },
            warmups: 3,
        });
    };
    for registry in [Registry::Default, Registry::Mixed] {
        for lane in [Lane::Jsx, Lane::Tsx, Lane::Tsrx, Lane::PreparedTsrx] {
            for rows in [1, 16, 128] {
                add(registry, lane, Shape::Positive, rows);
            }
        }
    }
    for lane in [Lane::Jsx, Lane::Tsx] {
        for rows in [1, 16] {
            add(Registry::Mixed, lane, Shape::RefusedRoot, rows);
        }
    }
    for (registry, lane) in [
        (Registry::Default, Lane::Jsx),
        (Registry::Mixed, Lane::Jsx),
        (Registry::Default, Lane::Tsrx),
        (Registry::Mixed, Lane::Tsrx),
        (Registry::Mixed, Lane::PreparedTsrx),
    ] {
        add(registry, lane, Shape::Zero, 0);
    }
    for (registry, lane) in [
        (Registry::Default, Lane::Jsx),
        (Registry::Mixed, Lane::Tsx),
        (Registry::Default, Lane::Tsrx),
        (Registry::Mixed, Lane::PreparedTsrx),
    ] {
        add(registry, lane, Shape::Syntax, 0);
    }
    for registry in [Registry::Default, Registry::Mixed] {
        for lane in [Lane::Tsrx, Lane::PreparedTsrx] {
            add(registry, lane, Shape::RefusedRegion, 1);
        }
    }
    assert_eq!(cases.len(), 41);
    cases
}
