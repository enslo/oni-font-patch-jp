#!/bin/bash
# Starts a virtual screen that can be seen from a browser, and Steam on it.
set -euo pipefail

GAME_DATA="$HOME/.config/unity3d/Klei/Oxygen Not Included"

# What a previous run may have left behind. Steam is not running yet at this point.
rm -f /tmp/.X0-lock /tmp/.X11-unix/X0 "$HOME/.steam/steam.pid" "$HOME/.steam/steam.pipe"

Xvfb "$DISPLAY" -screen 0 "${RESOLUTION:-1600x900}x24" +extension GLX -noreset &
until xdpyinfo > /dev/null 2>&1; do
    sleep 0.2
done

openbox &
x11vnc -display "$DISPLAY" -forever -shared -nopw -localhost -rfbport 5900 -quiet -bg -o /tmp/x11vnc.log
websockify --web /usr/share/novnc 6080 localhost:5900 > /tmp/websockify.log 2>&1 &
pulseaudio --start --exit-idle-time=-1 || true # The game needs a sound device, even if nobody hears it.

# The mod is copied, because the mounted directory is read-only.
mkdir -p "$GAME_DATA/mods/Dev"
cp -r /mods/. "$GAME_DATA/mods/Dev/"

# Lets Steam quit by itself when the container is stopped. Killing it may leave broken files in the volume.
stop() {
    trap '' TERM INT
    if kill -0 "$steam_pid" 2> /dev/null; then
        echo "Waiting for Steam to quit..."
        steam -shutdown || true
        wait "$steam_pid" || true
    fi

    echo "Stopped."
    exit 0
}

echo "Open http://localhost:6080/vnc.html?autoconnect=true&resize=scale"
dbus-run-session -- steam -cef-disable-gpu &
steam_pid=$!
trap stop TERM INT

status=0
wait "$steam_pid" || status=$?
echo "Steam exited with status $status."

# Keeps the container after a crash, so that the logs can be examined.
if [ "$status" -ne 0 ]; then
    echo "The container is kept running for investigation. Press Ctrl+C to stop it."
    sleep infinity &
    wait $!
fi
