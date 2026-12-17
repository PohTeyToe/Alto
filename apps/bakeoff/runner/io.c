// Bakeoff's record of how each process a Bash call's shell starts ends: a library the call's shell loads (LD_PRELOAD,
// which commands.bash sets as it starts the shell again; its subshells, forks of it, have it too). It wraps the
// shell's fork and waitpid, which do and answer exactly what they would without it, and writes to
// /trace/bakeoff/io.jsonl a line for each:
//
//   {"k":<call>,"sp":<pid>,"n":<seq>,"p":<pid>,"fork":<pid>}   the shell (p) started a process for the command it is at
//   {"k":<call>,"p":<pid>,"wait":<pid>,"x":<status>}           a process it started ended: its exit status, or 128 +
//                                                               the signal that killed it
//
// k, sp and n name the command (commands.jsonl's call, the pid of the shell that recorded it, and its seq there):
// commands.bash tells this library before each command by asking bash whether /dev/null/bakeoff/<k>/<sp>/<n> exists
// (bash's stat, which this wraps and answers as stat would: no). That gives each command its own status where bash's
// PIPESTATUS can't, the elements of a call's last pipeline (`git log | head`). The library takes LD_PRELOAD out of the
// shell's environment as it starts, so nothing the shell runs loads it or sees it.
#define _GNU_SOURCE
#include <dlfcn.h>
#include <errno.h>
#include <fcntl.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/stat.h>
#include <sys/types.h>
#include <sys/wait.h>
#include <unistd.h>

#define LOG "/trace/bakeoff/io.jsonl"
#define SIGNAL "/dev/null/bakeoff/"
#define LOG_FD 977

static char cmd[160];  // "k":"…","sp":…,"n":…  of the command the shell is at; empty: none
static char call[80];  // "k":"…" of the call

static void emit(const char *line, int len) {
  static pid_t opened;
  static int fd = -1;
  if (len <= 0) return;
  if (fd < 0 || opened != getpid()) {
    int f = open(LOG, O_WRONLY | O_APPEND | O_CREAT | O_CLOEXEC, 0644);
    if (f < 0) return;
    // Far from the low fds bash uses (a pipeline's pipes, the fds it saves while it redirects).
    fd = fcntl(f, F_DUPFD_CLOEXEC, LOG_FD);
    close(f);
    opened = getpid();
  }
  if (fd >= 0) (void)!write(fd, line, (size_t)len);
}

/** /dev/null/bakeoff/<k>/<sp>/<n>: the command the shell is at now; /dev/null/bakeoff/end: none. */
static int told(const char *path) {
  if (strncmp(path, SIGNAL, strlen(SIGNAL)) != 0) return 0;
  const char *k = path + strlen(SIGNAL);
  const char *a = strchr(k, '/'), *b = a ? strchr(a + 1, '/') : NULL;
  if (!a || !b || a - k > 60) cmd[0] = 0;
  else {
    snprintf(cmd, sizeof cmd, "\"k\":\"%.*s\",\"sp\":%ld,\"n\":%ld", (int)(a - k), k, strtol(a + 1, NULL, 10), strtol(b + 1, NULL, 10));
    snprintf(call, sizeof call, "\"k\":\"%.*s\"", (int)(a - k), k);
  }
  return 1;
}

int stat(const char *restrict path, struct stat *restrict buf) {
  static int (*real)(const char *restrict, struct stat *restrict);
  if (!real) real = dlsym(RTLD_NEXT, "stat");
  if (path && told(path)) {
    errno = ENOTDIR;
    return -1;
  }
  return real(path, buf);
}

pid_t fork(void) {
  static pid_t (*real)(void);
  if (!real) real = dlsym(RTLD_NEXT, "fork");
  pid_t pid = real();
  int saved = errno;
  if (pid > 0 && cmd[0]) {
    char line[256];
    emit(line, snprintf(line, sizeof line, "{%s,\"p\":%d,\"fork\":%d}\n", cmd, (int)getpid(), (int)pid));
  }
  errno = saved;
  return pid;
}

pid_t waitpid(pid_t pid, int *status, int options) {
  static pid_t (*real)(pid_t, int *, int);
  if (!real) real = dlsym(RTLD_NEXT, "waitpid");
  int own, *s = status ? status : &own;
  pid_t r = real(pid, s, options);
  int saved = errno;
  if (r > 0 && call[0] && (WIFEXITED(*s) || WIFSIGNALED(*s))) {
    char line[160];
    emit(line, snprintf(line, sizeof line, "{%s,\"p\":%d,\"wait\":%d,\"x\":%d}\n", call, (int)getpid(), (int)r, WIFEXITED(*s) ? WEXITSTATUS(*s) : 128 + WTERMSIG(*s)));
  }
  errno = saved;
  return r;
}

/** As the shell starts: LD_PRELOAD out of its environment, so what it runs neither loads this nor sees it. */
__attribute__((constructor)) static void start(void) { unsetenv("LD_PRELOAD"); }
