#!/bin/sh
# Makes clip.webm, two seconds of ffmpeg's test picture.
ffmpeg -y -loglevel error -f lavfi -i testsrc=size=160x120:rate=5:duration=2 -c:v libvpx -b:v 30k -an "$(dirname "$0")/clip.webm"
