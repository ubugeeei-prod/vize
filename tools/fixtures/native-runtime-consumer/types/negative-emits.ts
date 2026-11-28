import { NativeButton } from "@vizejs/native-runtime";

declare const button: InstanceType<typeof NativeButton>;
button.$emit("press", 1);
button.$emit("click");
