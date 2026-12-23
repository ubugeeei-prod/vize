#define _GNU_SOURCE
#include <fcntl.h>
#include <stdio.h>
#include <sys/ioctl.h>
#include <unistd.h>

// Print how many bytes wait in a pipe. FIONREAD does not consume them.
int main(int argc, char **argv) {
    if (argc != 2) return 2;
    int fd = open(argv[1], O_RDONLY | O_NONBLOCK | O_CLOEXEC);
    if (fd < 0) {
        perror("open");
        return 1;
    }
    int count = 0;
    if (ioctl(fd, FIONREAD, &count) < 0) {
        perror("ioctl");
        close(fd);
        return 1;
    }
    printf("%d", count);
    close(fd);
    return 0;
}
