import { NativeButton, NativeText, NativeView } from "@vizejs/native-runtime";

declare const button: InstanceType<typeof NativeButton>;
button.$emit("press");
const label: InstanceType<typeof NativeText>["$props"]["text"] = "typed text";
const gap: InstanceType<typeof NativeView>["$props"]["gap"] = 12;
void label;
void gap;
