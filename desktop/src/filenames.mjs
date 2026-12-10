// A PDF title must be a valid suggestion on both Windows and macOS.
export function pdfFileName(name) {
  let stem =
    Array.from(typeof name === "string" ? name : "Legible")
      .slice(0, 120)
      .join("")
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, "-")
      .replace(/\.pdf$/i, "")
      .trim()
      .replace(/[. ]+$/g, "") || "Legible";
  if (/^(con|prn|aux|nul|com[1-9¹²³]|lpt[1-9¹²³])(?:\.|$)/i.test(stem))
    stem = "Legible - " + stem;
  return stem + ".pdf";
}
