#define _GNU_SOURCE
#include <errno.h>
#include <pthread.h>
#include <sched.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <sys/syscall.h>
#include <unistd.h>

static pthread_barrier_t mapped;
static const size_t retained_bytes = 40 * 1024 * 1024;

static void barrier(void) {
  int result = pthread_barrier_wait(&mapped);
  if (result != 0 && result != PTHREAD_BARRIER_SERIAL_THREAD) {
    errno = result;
    perror("pthread_barrier_wait");
    _exit(2);
  }
}

static void *worker(void *unused) {
  (void)unused;
  volatile unsigned char *memory =
      mmap(NULL, retained_bytes, PROT_READ | PROT_WRITE, MAP_PRIVATE | MAP_ANONYMOUS, -1, 0);
  if (memory == MAP_FAILED) {
    perror("mmap");
    _exit(2);
  }
  for (size_t offset = 0; offset < retained_bytes; offset += 4096) memory[offset] = 0x5a;
  barrier();

  // Observe the leader's actual terminal state before announcing readiness.
  // The live worker retains the shared address space until its parent releases stdin.
  for (;;) {
    char stat[4096];
    FILE *file = fopen("/proc/self/stat", "r");
    if (file == NULL || fgets(stat, sizeof(stat), file) == NULL) {
      perror("leader stat");
      _exit(2);
    }
    fclose(file);
    char *comm_end = strrchr(stat, ')');
    if (comm_end != NULL && comm_end[1] == ' ' && comm_end[2] == 'Z') break;
    sched_yield();
  }
  printf("{\"pid\":%d,\"tid\":%ld,\"bytes\":%zu}\n", getpid(), syscall(SYS_gettid), retained_bytes);
  fflush(stdout);
  char release;
  if (read(STDIN_FILENO, &release, 1) < 0) {
    perror("release");
    _exit(2);
  }
  munmap((void *)memory, retained_bytes);
  return NULL;
}

int main(void) {
  alarm(10);
  int result = pthread_barrier_init(&mapped, NULL, 2);
  if (result != 0) {
    errno = result;
    perror("pthread_barrier_init");
    return 2;
  }
  pthread_t thread;
  result = pthread_create(&thread, NULL, worker, NULL);
  if (result != 0) {
    errno = result;
    perror("pthread_create");
    return 2;
  }
  barrier();
  pthread_exit(NULL);
}
