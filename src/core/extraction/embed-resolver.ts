import { getInertDocument, isSafeImageSrc, isSafeLinkHref } from './html-utils';
import { ImageResolver } from './image-resolver';

/**
 * Stand-ins for videos, players and live demos.
 *
 * The reader can't run a frame, and dropping it leaves a hole in the article. A known
 * provider's frame becomes a picture or a line of text that links to the original.
 * Frames of anyone else are left out: most of those are ads.
 */

interface Embed {
  /** What the link says, for example "Watch on YouTube". */
  label: string;
  href: string;
  image?: string;
}

interface Provider {
  host: RegExp;
  label: string;
  /** Address of the original page, or null if this isn't one of its embeds. */
  link: (url: URL) => string | null;
  image?: (url: URL) => string | null;
}

// "videoseries" is as long as an id, but means a playlist
const YOUTUBE_ID = /^\/(?:embed|v|shorts|live)\/(?!videoseries)([\w-]{11})(?:\/|$)/;

const youtubeId = (url: URL) => YOUTUBE_ID.exec(url.pathname)?.[1] ?? null;

/** Link built from one part of the embed's path. */
const fromPath =
  (path: RegExp, build: (...parts: string[]) => string) =>
  (url: URL): string | null => {
    const match = path.exec(url.pathname);
    return match ? build(...match.slice(1).map((part) => part ?? '')) : null;
  };

/** The same address with the parts that ask for the embedded version removed. */
const withoutParams =
  (path: RegExp, ...params: string[]) =>
  (url: URL): string | null => {
    if (!path.test(url.pathname)) return null;
    const link = new URL(url.href);
    params.forEach((param) => link.searchParams.delete(param));
    return link.href;
  };

/** Link that the embed carries as a parameter, if it leads to one of `hosts`. */
const fromParam = (url: URL, param: string, hosts: RegExp): string | null => {
  try {
    const link = new URL(url.searchParams.get(param) || '');
    return /^https?:$/.test(link.protocol) && hosts.test(link.hostname) ? link.href : null;
  } catch {
    return null;
  }
};

const PROVIDERS: Provider[] = [
  {
    host: /^(www\.|m\.)?youtube(-nocookie)?\.com$/,
    label: 'Watch on YouTube',
    link: (url) => {
      const id = youtubeId(url);
      if (id) {
        const start = parseInt(url.searchParams.get('start') || '', 10);
        return `https://www.youtube.com/watch?v=${id}${start > 0 ? `&t=${start}` : ''}`;
      }
      const list = url.searchParams.get('list') || '';
      return url.pathname.startsWith('/embed') && /^[\w-]{10,64}$/.test(list)
        ? `https://www.youtube.com/playlist?list=${list}`
        : null;
    },
    image: (url) => {
      const id = youtubeId(url);
      return id ? `https://i.ytimg.com/vi/${id}/hqdefault.jpg` : null;
    },
  },
  {
    host: /^player\.vimeo\.com$/,
    label: 'Watch on Vimeo',
    link: (url) => {
      const id = /^\/video\/(\d+)/.exec(url.pathname)?.[1];
      if (!id) return null;
      // Unlisted videos need the key as well
      const key = url.searchParams.get('h') || '';
      return `https://vimeo.com/${id}${/^[0-9a-f]+$/.test(key) ? `/${key}` : ''}`;
    },
  },
  {
    host: /^tv\.naver\.com$/,
    label: 'Watch on Naver TV',
    link: fromPath(/^\/embed\/(\d+)/, (id) => `https://tv.naver.com/v/${id}`),
  },
  {
    host: /^((play-)?tv\.kakao\.com|kakaotv\.daum\.net)$/,
    label: 'Watch on Kakao TV',
    link: fromPath(/\/cliplink\/(\w+)/, (id) => `https://tv.kakao.com/v/${id}`),
  },
  {
    host: /^(www|geo)\.dailymotion\.com$/,
    label: 'Watch on Dailymotion',
    link: (url) => {
      const id =
        /^\/embed\/video\/(\w+)/.exec(url.pathname)?.[1] ?? url.searchParams.get('video') ?? '';
      return /^\w+$/.test(id) ? `https://www.dailymotion.com/video/${id}` : null;
    },
  },
  {
    host: /^embed\.ted\.com$/,
    label: 'Watch on TED',
    link: fromPath(
      /^\/talks\/(?:lang\/[\w-]+\/)?([\w-]+)/,
      (id) => `https://www.ted.com/talks/${id}`
    ),
  },
  {
    host: /^player\.bilibili\.com$/,
    label: 'Watch on Bilibili',
    link: (url) => {
      const id = url.searchParams.get('bvid') || '';
      return /^BV\w+$/.test(id) ? `https://www.bilibili.com/video/${id}` : null;
    },
  },
  {
    host: /^(player|clips)\.twitch\.tv$/,
    label: 'Watch on Twitch',
    link: (url) => {
      const get = (name: string) => url.searchParams.get(name) || '';
      if (/^\w[\w-]*$/.test(get('clip'))) return `https://clips.twitch.tv/${get('clip')}`;
      const video = get('video').replace(/^v/, '');
      if (/^\d+$/.test(video)) return `https://www.twitch.tv/videos/${video}`;
      return /^\w+$/.test(get('channel')) ? `https://www.twitch.tv/${get('channel')}` : null;
    },
  },
  {
    host: /^(www\.)?loom\.com$/,
    label: 'Watch on Loom',
    link: fromPath(/^\/embed\/(\w+)/, (id) => `https://www.loom.com/share/${id}`),
  },
  {
    host: /^fast\.wistia\.(net|com)$/,
    label: 'Watch the video',
    link: withoutParams(/^\/embed\/iframe\/\w+/),
  },
  {
    host: /^codepen\.io$/,
    label: 'Open on CodePen',
    link: fromPath(
      /^\/((?:team\/)?[\w-]+)\/embed\/(?:preview\/)?(\w+)/,
      (user, id) => `https://codepen.io/${user}/pen/${id}`
    ),
  },
  {
    host: /^codesandbox\.io$/,
    label: 'Open on CodeSandbox',
    link: fromPath(/^\/embed\/([\w./-]+)/, (id) => `https://codesandbox.io/s/${id}`),
  },
  {
    host: /^stackblitz\.com$/,
    label: 'Open on StackBlitz',
    link: withoutParams(/^\/(edit|github|fork)\//, 'embed', 'view', 'hideNavigation', 'ctl'),
  },
  {
    host: /^jsfiddle\.net$/,
    label: 'Open on JSFiddle',
    link: fromPath(/^\/([\w/-]+?)\/embedded(?:\/|$)/, (id) => `https://jsfiddle.net/${id}/`),
  },
  {
    host: /^(www\.)?desmos\.com$/,
    label: 'Open on Desmos',
    link: withoutParams(/^\/(calculator|geometry|3d)\/\w+/, 'embed'),
  },
  {
    host: /^(www\.)?geogebra\.org$/,
    label: 'Open on GeoGebra',
    link: fromPath(/^\/material\/iframe\/id\/(\w+)/, (id) => `https://www.geogebra.org/m/${id}`),
  },
  {
    host: /^open\.spotify\.com$/,
    label: 'Listen on Spotify',
    link: fromPath(
      /^\/embed(?:-podcast)?\/(track|album|playlist|episode|show|artist)\/(\w+)/,
      (kind, id) => `https://open.spotify.com/${kind}/${id}`
    ),
  },
  {
    host: /^w\.soundcloud\.com$/,
    label: 'Listen on SoundCloud',
    link: (url) =>
      url.pathname.startsWith('/player')
        ? // The API address of a track can't be opened, but the player itself can
          (fromParam(url, 'url', /^(www\.)?soundcloud\.com$/) ?? url.href)
        : null,
  },
  {
    host: /^embed\.(music|podcasts)\.apple\.com$/,
    label: 'Listen on Apple',
    link: (url) => `https://${url.hostname.slice('embed.'.length)}${url.pathname}${url.search}`,
  },
  {
    host: /^(www|embed)\.figma\.com$/,
    label: 'Open on Figma',
    link: (url) => {
      if (url.pathname === '/embed') return fromParam(url, 'url', /^(www\.)?figma\.com$/);
      if (url.hostname !== 'embed.figma.com') return null;
      return `https://www.figma.com${url.pathname}`;
    },
  },
  {
    host: /^docs\.google\.com$/,
    label: 'Open on Google Docs',
    link: withoutParams(/^\/(document|presentation|spreadsheets|forms)\//, 'embedded', 'widget'),
  },
  {
    host: /^(www\.google\.com|maps\.google\.com)$/,
    label: 'Open on Google Maps',
    link: withoutParams(/^\/maps/),
  },
  {
    host: /^platform\.twitter\.com$/,
    label: 'View on X',
    link: (url) => {
      const id = url.searchParams.get('id') || '';
      return /^\d+$/.test(id) ? `https://x.com/i/status/${id}` : null;
    },
  },
  {
    host: /^www\.instagram\.com$/,
    label: 'View on Instagram',
    link: fromPath(
      /^\/(p|reel|tv)\/([\w-]+)\/embed/,
      (kind, id) => `https://www.instagram.com/${kind}/${id}/`
    ),
  },
];

/** Elements that show something from elsewhere, in the order they are handled. */
export const EMBED_SELECTOR = 'iframe, video, audio, lite-youtube, lite-vimeo';

const FRAME_SRC_ATTRIBUTES = [
  'src',
  'data-src',
  'data-lazy-src',
  'data-original',
  'data-litespeed-src',
];

/** Titles that players give every video. */
const GENERIC_TITLE =
  /^((youtube|vimeo|embedded|video|audio|media|spotify|soundcloud|player|embed|iframe|content|widget)[\s-]*)+(player|embed)?( from youtube)?$/i;

/** The original behind a frame, or null if its provider isn't a known one. */
export function recognizeEmbed(src: string, baseUrl?: string): Embed | null {
  let url: URL;
  try {
    url = new URL(src, baseUrl);
  } catch {
    return null;
  }
  if (!/^https?:$/.test(url.protocol)) return null;
  const provider = PROVIDERS.find((candidate) => candidate.host.test(url.hostname));
  const href = provider?.link(url);
  if (!provider || !href) return null;
  return { label: provider.label, href, image: provider.image?.(url) ?? undefined };
}

/**
 * Markup that takes the place of an embedded element, or null if there is nothing to
 * show for it. `live` is the element on the page, when there is one.
 */
export function renderEmbed(el: Element, live: Element | null, baseUrl: string): string | null {
  const tag = el.localName;
  let title = (el.getAttribute('title') || el.getAttribute('aria-label') || '').trim();
  let embed: Embed | null = null;

  if (tag === 'iframe') {
    for (const attr of FRAME_SRC_ATTRIBUTES) {
      const src = el.getAttribute(attr);
      embed = src ? recognizeEmbed(src, baseUrl) : null;
      if (embed) break;
    }
  } else if (tag === 'lite-youtube' || tag === 'lite-vimeo') {
    const id = encodeURIComponent(el.getAttribute('videoid') || '');
    title = (el.getAttribute('videotitle') || el.getAttribute('playlabel') || title).trim();
    embed = recognizeEmbed(
      tag === 'lite-youtube'
        ? `https://www.youtube.com/embed/${id}`
        : `https://player.vimeo.com/video/${id}`
    );
  } else {
    embed = mediaFile(el, live, baseUrl);
  }
  if (!embed) return null;

  if (title.length < 3 || GENERIC_TITLE.test(title)) title = '';
  return renderStandIn(embed, title.slice(0, 200));
}

/** A `<video>` or `<audio>` of the page itself. */
function mediaFile(el: Element, live: Element | null, baseUrl: string): Embed | null {
  const absolute = (value: string | null | undefined): string => {
    if (!value) return '';
    try {
      return new URL(value, baseUrl).href;
    } catch {
      return '';
    }
  };
  const sources = [
    (live as HTMLMediaElement | null)?.currentSrc,
    el.getAttribute('src'),
    ...Array.from(el.querySelectorAll('source')).map((source) => source.getAttribute('src')),
  ].map(absolute);
  // Streamed video has a blob: address that only works on the page itself
  const file = sources.find((src) => /^https?:/i.test(src)) ?? '';
  const poster = el.localName === 'video' ? absolute(el.getAttribute('poster')) : '';
  const image = isSafeImageSrc(poster) && !ImageResolver.isPlaceholder(poster) ? poster : undefined;
  if (!file && !image) return null;
  if (el.localName === 'audio') return { label: 'Listen to the audio', href: file };
  return {
    label: file ? 'Watch the video' : 'This video plays on the page itself',
    href: file,
    image,
  };
}

function renderStandIn(embed: Embed, title: string): string {
  const doc = getInertDocument();
  const figure = doc.createElement('figure');
  figure.className = 'parsely-embed';
  const link = (content: Node): Node => {
    if (!embed.href || !isSafeLinkHref(embed.href)) return content;
    const a = doc.createElement('a');
    a.setAttribute('href', embed.href);
    a.appendChild(content);
    return a;
  };

  if (embed.image) {
    const img = doc.createElement('img');
    img.setAttribute('src', embed.image);
    img.setAttribute('alt', title);
    figure.appendChild(link(img));
  }
  const caption = doc.createElement('figcaption');
  if (title) caption.append(title, doc.createElement('br'));
  caption.appendChild(link(doc.createTextNode(embed.label)));
  figure.appendChild(caption);
  return figure.outerHTML;
}
