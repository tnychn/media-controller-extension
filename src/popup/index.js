import Icons from "./icons.js";
import { getAccessibleColor } from "./color.js";

let background;

const $main = document.querySelector("main");
const parser = new DOMParser();

function appendIcon($button, source) {
  const parsed = parser.parseFromString(source, "image/svg+xml");
  const $svg = parsed.documentElement;
  if ($svg.nodeName.toLowerCase() !== "svg" || parsed.querySelector("parsererror")) {
    throw new Error("Invalid bundled SVG icon");
  }
  $button.appendChild(document.importNode($svg, true));
}

function createButton({ title, className, color, icon, onClick }) {
  const $button = document.createElement("button");
  $button.type = "button";
  $button.title = title;
  $button.className = className;
  $button.style.color = color;
  appendIcon($button, icon);
  $button.addEventListener("click", onClick);
  return $button;
}

function createImage(src, width, height) {
  if (!src) return null;
  const $image = document.createElement("img");
  $image.src = src;
  if (width !== undefined) $image.width = width;
  if (height !== undefined) $image.height = height;
  $image.referrerPolicy = "no-referrer";
  return $image;
}

const $tab = (tab) => {
  const $root = document.createElement("div");
  $root.className = "tab";
  $root.dataset.tid = String(tab.id);

  const color = getAccessibleColor(tab.color);
  const backgroundColor = `rgba(${tab.color.join(",")})`;

  const $meta = document.createElement("div");
  $meta.className = "tab-meta";
  $meta.style.backgroundColor = backgroundColor;
  $meta.style.color = color;

  const $info = document.createElement("div");
  $info.className = "tab-meta-info";

  const $url = document.createElement("div");
  $url.className = "tab-meta-info-url";
  const $favicon = createImage(tab.favicon, 16, 16);
  if ($favicon) $url.appendChild($favicon);
  const $hostname = document.createElement("span");
  $hostname.textContent = tab.hostname ?? "";
  $url.appendChild($hostname);

  const $titleContainer = document.createElement("div");
  $titleContainer.className = "tab-meta-info-title";
  const $title = document.createElement("span");
  $title.textContent = tab.title ?? "";
  $title.title = tab.title ?? "";
  $titleContainer.appendChild($title);
  $titleContainer.addEventListener("click", () => {
    browser.tabs.update(tab.id, { active: true });
    browser.windows.update(tab.wid, { focused: true });
  });

  $info.append($url, $titleContainer);

  const $controls = document.createElement("div");
  $controls.className = "tab-meta-controls";
  $controls.style.visibility = tab.media === null ? "hidden" : "visible";

  $controls.append(
    createButton({
      title: "Seek Backward",
      className: "control-backward",
      color,
      icon: Icons.backward,
      onClick: () =>
        browser.tabs.executeScript(tab.id, {
          code: "window.$media.fastSeek(Math.max(window.$media.currentTime-5, 0));",
        }),
    }),
    createButton({
      title: tab.media?.paused ? "Play" : "Pause",
      className: "control-playpause",
      color,
      icon: tab.media?.paused ? Icons.play : Icons.pause,
      onClick: () =>
        browser.tabs.executeScript(tab.id, {
          code: `${tab.media.paused ? "window.$media.play();" : "window.$media.pause();"}`,
        }),
    }),
    createButton({
      title: "Seek Forward",
      className: "control-forward",
      color,
      icon: Icons.forward,
      onClick: () =>
        browser.tabs.executeScript(tab.id, {
          code: "window.$media.fastSeek(window.$media.currentTime+5);",
        }),
    }),
    createButton({
      title: tab.media?.muted ? "Unmute" : "Mute",
      className: "control-mute",
      color,
      icon: tab.media?.muted ? Icons.muted : Icons.unmuted,
      onClick: () =>
        browser.tabs.executeScript(tab.id, {
          code: "window.$media.muted = !window.$media.muted;",
        }),
    })
  );

  const $life = document.createElement("div");
  $life.className = "tab-meta-life";
  $life.append(
    createButton({
      title: "Remove from List",
      className: "life-remove",
      color,
      icon: Icons.remove,
      onClick: () => {
        if (background.__tabs__.has(tab.id)) background.unregister(tab.id);
      },
    }),
    createButton({
      title: "Close Tab",
      className: "life-close",
      color,
      icon: Icons.close,
      onClick: () => browser.tabs.remove(tab.id),
    })
  );

  $meta.append($info, $controls, $life);

  const $thumbnail = document.createElement("div");
  $thumbnail.className = "tab-thumbnail";
  const $thumbnailImage = createImage(tab.thumbnail);
  if ($thumbnailImage) $thumbnail.appendChild($thumbnailImage);

  $root.append($meta, $thumbnail);
  return $root;
};

window.add = async function (tab) {
  if ($main.querySelector(`div[data-tid="${tab.id}"]`) === null) {
    $main.prepend($tab(tab));
  }
};

window.del = async function (tid) {
  $main.querySelector(`div[data-tid="${tid}"]`)?.remove();
  if ($main.querySelectorAll("div.tab").length === 0) {
    window.close();
  }
};

window.update = async function (tab) {
  $main.querySelector(`div[data-tid="${tab.id}"]`)?.replaceWith($tab(tab));
};

(async () => {
  background = await browser.runtime.getBackgroundPage();
  Array.from(background.__tabs__.values()).reverse().forEach(window.add);
})();
