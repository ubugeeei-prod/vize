/* Linux-only external observer. CPU accounting is wait4's child timeval,
 * not the observer's clock and not GNU time's rounded display.
 * https://man7.org/linux/man-pages/man2/wait4.2.html
 * https://man7.org/linux/man-pages/man2/getrusage.2.html
 */
#define _DEFAULT_SOURCE
#if !defined(__linux__)
#error "This observer requires Linux wait4 accounting and KiB ru_maxrss."
#endif
#include <errno.h>
#include <fcntl.h>
#include <inttypes.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/resource.h>
#include <sys/time.h>
#include <sys/wait.h>
#include <time.h>
#include <unistd.h>

static void fail(const char *message) {
  perror(message);
  exit(125);
}

static uint64_t clock_ns(clockid_t clock) {
  struct timespec value;
  if (clock_gettime(clock, &value) != 0) fail("clock_gettime");
  if (value.tv_sec < 0 || value.tv_nsec < 0 || value.tv_nsec >= 1000000000L ||
      (uint64_t)value.tv_sec > UINT64_MAX / UINT64_C(1000000000)) {
    errno = ERANGE;
    fail("clock range");
  }
  return (uint64_t)value.tv_sec * UINT64_C(1000000000) + (uint64_t)value.tv_nsec;
}

static uint64_t cpu_us(struct timeval value) {
  if (value.tv_sec < 0 || value.tv_usec < 0 || value.tv_usec >= 1000000L ||
      (uint64_t)value.tv_sec > UINT64_MAX / UINT64_C(1000000)) {
    errno = ERANGE;
    fail("CPU timeval range");
  }
  return (uint64_t)value.tv_sec * UINT64_C(1000000) + (uint64_t)value.tv_usec;
}

static int exclusive(const char *path) {
  int fd = open(path, O_CREAT | O_EXCL | O_WRONLY | O_CLOEXEC, 0600);
  if (fd < 0) fail("exclusive output");
  return fd;
}

int main(int argc, char **argv) {
  /* These direct children qualify CPU-vs-sleep separation on the real runner. */
  if (argc == 2 && strcmp(argv[1], "--control-cpu") == 0) {
    uint64_t start = clock_ns(CLOCK_THREAD_CPUTIME_ID);
    while (clock_ns(CLOCK_THREAD_CPUTIME_ID) - start < UINT64_C(20000000)) {}
    puts("cpu-control-complete");
    return 0;
  }
  if (argc == 2 && strcmp(argv[1], "--control-sleep") == 0) {
    struct timespec delay = {.tv_sec = 0, .tv_nsec = 20000000};
    while (nanosleep(&delay, &delay) != 0) {
      if (errno != EINTR) fail("nanosleep");
    }
    puts("sleep-control-complete");
    return 0;
  }
  if (argc == 2 && strcmp(argv[1], "--control-memory") == 0) {
    size_t bytes = 8U * 1024U * 1024U;
    volatile unsigned char *block = malloc(bytes);
    if (block == NULL) fail("memory control allocation");
    unsigned int checksum = 0;
    for (size_t offset = 0; offset < bytes; offset += 4096U) block[offset] = 7;
    for (size_t offset = 0; offset < bytes; offset += 4096U) checksum += block[offset];
    printf("memory-control-%u\n", checksum);
    /* Retain the touched pages until this short-lived control process exits. */
    return checksum == 14336U ? 0 : 124;
  }
  if (argc < 6 || strcmp(argv[4], "--") != 0) {
    fputs("usage: command-rusage receipt.json stdout stderr -- command [args...]\n", stderr);
    return 125;
  }
  struct timespec resolution;
  if (clock_getres(CLOCK_MONOTONIC_RAW, &resolution) != 0) fail("clock_getres");
  int report_fd = exclusive(argv[1]);
  int output_fd = exclusive(argv[2]);
  int error_fd = exclusive(argv[3]);
  uint64_t start = clock_ns(CLOCK_MONOTONIC_RAW);
  pid_t child = fork();
  if (child < 0) fail("fork");
  if (child == 0) {
    if (dup2(output_fd, STDOUT_FILENO) < 0 || dup2(error_fd, STDERR_FILENO) < 0) _exit(126);
    close(output_fd);
    close(error_fd);
    close(report_fd);
    execvp(argv[5], &argv[5]);
    perror("execvp");
    _exit(127);
  }
  close(output_fd);
  close(error_fd);
  int status;
  struct rusage usage;
  pid_t waited;
  do { waited = wait4(child, &status, 0, &usage); } while (waited < 0 && errno == EINTR);
  if (waited != child) fail("wait4");
  uint64_t end = clock_ns(CLOCK_MONOTONIC_RAW);
  if (end < start) { errno = ERANGE; fail("wall clock regressed"); }
  FILE *report = fdopen(report_fd, "w");
  if (report == NULL) fail("fdopen");
  int code = WIFEXITED(status) ? WEXITSTATUS(status) : 128 + WTERMSIG(status);
  int written = fprintf(report,
      "{\"schemaVersion\":1,\"pid\":%ld,\"exitCode\":%d,\"signal\":%d,"
      "\"wallNs\":%" PRIu64 ",\"userCpuUs\":%" PRIu64 ",\"systemCpuUs\":%" PRIu64 ","
      "\"maxRssKiB\":%ld,\"minorFaults\":%ld,\"majorFaults\":%ld,"
      "\"voluntarySwitches\":%ld,\"involuntarySwitches\":%ld,"
      "\"wallClock\":\"CLOCK_MONOTONIC_RAW\",\"wallClockResolutionNs\":%ld,"
      "\"cpuSource\":\"Linux wait4 child timeval (microseconds)\","
      "\"scope\":\"wait4 child accounting; not observer CPU or a simultaneous process-tree RSS peak\"}\n",
      (long)child, code, WIFSIGNALED(status) ? WTERMSIG(status) : 0,
      end - start, cpu_us(usage.ru_utime), cpu_us(usage.ru_stime), usage.ru_maxrss,
      usage.ru_minflt, usage.ru_majflt, usage.ru_nvcsw, usage.ru_nivcsw,
      resolution.tv_sec * 1000000000L + resolution.tv_nsec);
  if (written < 0 || fclose(report) != 0) fail("write receipt");
  return code;
}
