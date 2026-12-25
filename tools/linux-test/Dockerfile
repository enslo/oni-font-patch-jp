# Runs the native Linux version of the game with Steam, without a GPU. See README.md for how to use it.
FROM ubuntu:24.04

ENV DEBIAN_FRONTEND=noninteractive

# Mesa provides both OpenGL and Vulkan on the CPU. The i386 libraries are for the Steam client.
# The package lists are kept, because Steam checks them and stops to update them if they are missing.
RUN dpkg --add-architecture i386 \
    && apt-get update \
    && apt-get install -y --no-install-recommends ca-certificates curl \
    && curl -fsSL -o /usr/share/keyrings/steam.gpg https://repo.steampowered.com/steam/archive/stable/steam.gpg \
    && echo 'deb [arch=amd64,i386 signed-by=/usr/share/keyrings/steam.gpg] https://repo.steampowered.com/steam/ stable steam' > /etc/apt/sources.list.d/steam.list \
    && apt-get update \
    && apt-get install -y --no-install-recommends \
        dbus-x11 fonts-noto-cjk locales openbox pciutils pulseaudio x11-utils xterm \
        xdg-desktop-portal xdg-desktop-portal-gtk xdg-utils \
        novnc websockify x11vnc xvfb \
        libgl1:i386 libgl1-mesa-dri libgl1-mesa-dri:i386 libglx-mesa0:i386 \
        mesa-utils mesa-vulkan-drivers mesa-vulkan-drivers:i386 vulkan-tools \
        steam-launcher steam-libs-amd64 steam-libs-i386:i386 \
    && locale-gen ja_JP.UTF-8

RUN useradd --create-home --shell /bin/bash steam \
    && mkdir -p /tmp/.X11-unix \
    && chmod 1777 /tmp/.X11-unix

COPY --chmod=755 start.sh /usr/local/bin/start.sh

USER steam
WORKDIR /home/steam
ENV DISPLAY=:0 LANG=ja_JP.UTF-8 LIBGL_ALWAYS_SOFTWARE=1

EXPOSE 6080
CMD ["start.sh"]
