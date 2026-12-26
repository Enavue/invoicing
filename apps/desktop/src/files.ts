import { invoke } from "./transport";

export async function saveFile(blob: Blob, name: string) {
  try {
    const content = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result).split(",")[1] ?? "");
      reader.onerror = () => reject("Cannot read export.");
      reader.readAsDataURL(blob);
    });
    const path = await invoke<string | null>("save_export", {
      input: { name, content },
    });
    if (path) {
      window.alert("Saved to " + path);
      return;
    }
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.download = name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(link.href), 30000);
  } catch (error) {
    window.alert("Export failed. " + String(error));
  }
}
