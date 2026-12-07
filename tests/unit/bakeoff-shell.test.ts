// Bakeoff's layout of a shell command (apps/bakeoff/src/shell.ts): one command per line at &&, ||, ; and |, never
// inside quotes, $( ), backticks, heredocs or escapes, and always the command's own text, cut and nothing else.
import { describe, expect, it } from "vitest";
import { shellLayout, shellLines } from "../../apps/bakeoff/src/shell";

/** The layout, after checking its lines are the command cut, nothing added or dropped. */
function layout(command: string): string {
  expect(shellLines(command).map((l) => l.text).join("")).toBe(command);
  return shellLayout(command);
}

describe("Bakeoff's shell layout", () => {
  it("puts each command on its own line, led by the operator that joins it", () => {
    expect(layout("mkdir -p /tmp/sw && cd /tmp/sw && npm pack statewire >/dev/null 2>&1 && ls package | head -50; wc -c README.md")).toBe(
      ["mkdir -p /tmp/sw", "  && cd /tmp/sw", "  && npm pack statewire >/dev/null 2>&1", "  && ls package", "  | head -50", "  ; wc -c README.md"].join("\n"),
    );
    expect(layout("test -f a || touch a")).toBe("test -f a\n  || touch a");
    expect(layout("make 2>&1 |& tee log")).toBe("make 2>&1\n  |& tee log");
  });

  it("leaves a single command as it is", () => {
    expect(layout("ls -la")).toBe("ls -la");
    expect(layout("")).toBe("");
  });

  it("never cuts inside quotes, however they hold && or |", () => {
    expect(layout(`echo "a && b | c; d" && echo 'x || y; z'`)).toBe(`echo "a && b | c; d"\n  && echo 'x || y; z'`);
    expect(layout(`grep -E "foo|bar" f && echo "it's \\"quoted\\" && more"`)).toBe(`grep -E "foo|bar" f\n  && echo "it's \\"quoted\\" && more"`);
    expect(layout(`echo foo"a && b"bar; ls`)).toBe(`echo foo"a && b"bar\n  ; ls`);
  });

  it("never cuts inside $( ), ${ }, $(( )) or backticks", () => {
    expect(layout(`out=$(cd x && ls | wc -l) && echo "$out"`)).toBe(`out=$(cd x && ls | wc -l)\n  && echo "$out"`);
    expect(layout("n=$(( 1 + $(echo 2 | cat) )); echo `date; whoami` ${HOME:-/root}")).toBe("n=$(( 1 + $(echo 2 | cat) ))\n  ; echo `date; whoami` ${HOME:-/root}");
    expect(layout(`echo "$(printf '%s' "a)b" && echo c)" | cat`)).toBe(`echo "$(printf '%s' "a)b" && echo c)"\n  | cat`);
  });

  it("keeps escapes and redirections whole", () => {
    expect(layout(`echo a \\&\\& b \\| c; echo \\; done`)).toBe(`echo a \\&\\& b \\| c\n  ; echo \\; done`);
    expect(layout("cmd >| out && cat <&3 &> log")).toBe("cmd >| out\n  && cat <&3 &> log");
  });

  it("keeps a heredoc's body whole, || and ; and all", () => {
    const command = "cat > a.sh <<'EOF'\necho one && echo two | tee x; done\nEOF\nchmod +x a.sh && ./a.sh";
    expect(layout(command)).toBe("cat > a.sh <<'EOF'\necho one && echo two | tee x; done\nEOF\nchmod +x a.sh\n  && ./a.sh");
    // <<- takes tabs off the delimiter's line; a quoted or unquoted delimiter alike.
    expect(layout('cat <<-END | grep x\n\ta && b\n\tEND\necho "after"')).toBe('cat <<-END\n  | grep x\n\ta && b\n\tEND\necho "after"');
    expect(layout("cat <<< 'a && b' && echo c")).toBe("cat <<< 'a && b'\n  && echo c");
  });

  it("indents a subshell's, a loop's and an if's commands by how deep they are", () => {
    expect(layout(`cd /tmp && for p in a b; do echo "=== $p"; curl -sL "https://x/$p" | head -250; done`)).toBe(
      ['cd /tmp', '  && for p in a b', '  ; do echo "=== $p"', '    ; curl -sL "https://x/$p"', '    | head -250', '  ; done'].join("\n"),
    );
    expect(layout("(cd x && make) || echo failed")).toBe("(cd x\n    && make)\n  || echo failed");
    expect(layout("if [ -f a ]; then echo a; else echo b; fi; echo done")).toBe(
      ["if [ -f a ]", "  ; then echo a", "  ; else echo b", "  ; fi", "  ; echo done"].join("\n"),
    );
  });

  it("joins a line continuation's lines, and leaves comments alone", () => {
    expect(layout("npm install \\\n  && npm test")).toBe("npm install\n  && npm test");
    expect(layout("ls # list && more | stuff\necho hi")).toBe("ls # list && more | stuff\necho hi");
  });
});
