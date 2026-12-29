// When two names of files or folders are one name. One rule for the cloud's file tree (workers/cloud/files/drive/tree.ts),
// which keeps names unique within a folder and reads addresses by it, and for the shell, where it makes or compares
// such a name. The command line is packed alone and holds a copy (packages/cli/src/drive.ts): change it with this.
//
// The same text can be written composed ("é" as one character, NFC) or decomposed ("e" and an accent, NFD), and looks
// the same either way. Keyboards give the first; macOS hands out the names of files on its disk in the second, Korean
// and accented ones among them. So a name is kept composed, and compared in that form whatever form it came or was kept
// in.

/** A name in the form Alto keeps it in: composed (NFC). Nothing else about it changes. */
export const keptForm = (name: string): string => name.normalize("NFC");

/** A name without halves of a character, as one cut at its most can end or begin with: half an emoji can't be sent in an address. */
export const wholeCharacters = (name: string): string => name.replace(/\p{Cs}/gu, "");

/** What a name is told from another by: case doesn't count, and neither does the form it is written in. Composed after lowercasing too: the lowercase of a composed name isn't always composed. */
export const nameKey = (name: string): string => keptForm(keptForm(name).toLowerCase());
