import { NativeButton, NativeText, NativeView } from "@vizejs/native-runtime";

declare const button: InstanceType<typeof NativeButton>;
button.$emit("press");
// @ts-expect-error The public press event has no payload.
button.$emit("press", 1);
// @ts-expect-error An unsupported event cannot cross the native boundary.
button.$emit("click");
const label: InstanceType<typeof NativeText>["$props"]["text"] = "typed text";
const gap: InstanceType<typeof NativeView>["$props"]["gap"] = 12;
void label;
void gap;
