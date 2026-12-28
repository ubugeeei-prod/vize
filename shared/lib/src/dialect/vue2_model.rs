/// Vue 2's input pre-transform reads the first truthy type expression
/// in `:type` then `v-bind:type` order, independently of source order.
/// With no truthy value it leaves both attributes for ordinary validation.
#[derive(Clone, Copy, Default, PartialEq, Eq)]
pub enum Vue2ModelType {
    #[default]
    Absent,
    Short,
    Long,
}

impl Vue2ModelType {
    pub fn observe(&mut self, name: &str, value: &str) {
        if !value.is_empty() {
            match name {
                ":type" => *self = Self::Short,
                "v-bind:type" if *self == Self::Absent => *self = Self::Long,
                _ => {}
            }
        }
    }

    /// Falling through to the long spelling also removes an empty short one.
    pub fn consumes(self, name: &str) -> bool {
        match name {
            ":type" => self != Self::Absent,
            "v-bind:type" => self == Self::Long,
            _ => false,
        }
    }
}
