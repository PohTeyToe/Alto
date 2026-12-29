// When two names of files or folders are one name. One rule for the cloud's file tree (workers/cloud/files/drive/tree.ts),
// which keeps names unique within a folder and reads addresses by it, and for everything beside it that makes or
// compares such a name: the shell, the command line, a host that keeps files on its own disk.
//
// The same text can be written composed ("é" as one character, NFC) or decomposed ("e" and an accent, NFD), and looks
// the same either way. Keyboards give the first; macOS hands out the names of files on its disk in the second, Korean
// and accented ones among them. So a name is kept composed, and compared in that form whatever form it came or was kept
// in. A name on a computer's own disk is never rewritten: it is only compared this way.

/** A name in the form Alto keeps it in: composed (NFC). Nothing else about it changes. */
export const keptForm = (name: string): string => name.normalize("NFC");

/** What a name is told from another by: case doesn't count, and neither does the form it is written in. Composed after lowercasing too: the lowercase of a composed name isn't always composed. */
export const nameKey = (name: string): string => keptForm(keptForm(name).toLowerCase());
