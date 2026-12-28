// Control and format characters, private use, lone surrogates, line and
// paragraph separators, everything Unicode says to draw as nothing (zero-width,
// bidi, tags, variation selectors, fillers), the blank braille cell, and spaces
// other than the plain one.
const HIDDEN =
  /[\p{Cc}\p{Cf}\p{Co}\p{Cs}\p{Zl}\p{Zp}\p{Default_Ignorable_Code_Point}\u2800]|(?! )\p{Zs}/gu;

/** Makes characters that cannot be seen visible, as codes like <U+200B>. */
export function showHidden(text: string): string {
  return text.replace(HIDDEN, (char) =>
    char === "\n" || char === "\t"
      ? char
      : `<U+${char.codePointAt(0)!.toString(16).toUpperCase().padStart(4, "0")}>`,
  );
}
