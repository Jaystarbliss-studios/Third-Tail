import type { Channel } from '../types/channel';

/**
 * Third Tail curated Featured lineup so the homepage opens immediately with
 * reliable global live HLS channels (plus Nickelodeon & Disney typed fallbacks).
 * Main global categories (Sports, Documentary, News, Kids, Animation, Movies)
 * dynamically load daily-updated feeds from iptv-org via /api/category-feed.
 */
export const DEMO_KIDS_M3U_URL =
  'https://iptv-org.github.io/iptv/categories/kids.m3u';

export const BUILTIN_CHANNELS: Channel[] = [
  {
    id: 'dw-news-en',
    tvgId: 'DWEnglish.de',
    countryCode: 'DE',
    countryName: 'Germany',
    name: 'DW News',
    category: 'News',
    sourceType: 'Live HLS',
    network: 'Deutsche Welle · Global Feed',
    description:
      'Live international journalism, European affairs, and breaking global reporting streamed directly via public HLS.',
    streamUrl:
      'https://amg01644-amg01644c1-amgplt0343.playout.now3.amagi.tv/ts-eu-w1-n2/playlist/amg01644-amg01644c1-amgplt0343/playlist.m3u8',
    fallback: {
      type: 'youtube-video',
      videoId: 'LuKwFajn37U',
    },
    featured: true,
    artworkTheme: 'france24',
  },
  {
    id: 'al-jazeera-en',
    tvgId: 'AlJazeeraEnglish.qa',
    countryCode: 'QA',
    countryName: 'Qatar',
    name: 'Al Jazeera English',
    category: 'News',
    sourceType: 'Live HLS',
    network: 'Al Jazeera Media Network · Free-to-Air',
    description:
      '24/7 international news, live studio broadcasts, and global reporting streamed via HLS with automatic relay support.',
    streamUrl: 'https://live-hls-apps-aje-fa.getaj.net/AJE/index.m3u8',
    fallback: {
      type: 'youtube-video',
      videoId: 'gCNeDWCI0vo',
    },
    featured: true,
    artworkTheme: 'aljazeera',
  },
  {
    id: 'red-bull-tv',
    tvgId: 'RedBullTV.at',
    countryCode: 'AT',
    countryName: 'Austria',
    name: 'Red Bull TV',
    category: 'Sports',
    sourceType: 'Live HLS',
    network: 'Global Action Sports · Adaptive HLS',
    description:
      'Live motorsport, outdoor expeditions, snow, bike, and adventure sports streamed in adaptive HLS.',
    streamUrl:
      'https://3ea22335.wurl.com/master/f36d25e7e52f1ba8d7e56eb859c636563214f541/UmFrdXRlblRWLWdiX1JlZEJ1bGxUVl9ITFM/playlist.m3u8',
    featured: true,
    artworkTheme: 'redbull',
  },
  {
    id: 'nasa-tv-public',
    tvgId: 'NASATV.us',
    countryCode: 'US',
    countryName: 'United States',
    name: 'NASA TV Public',
    category: 'Documentary',
    sourceType: 'Live HLS',
    network: 'NASA+ · Spaceflight & Orbital Feed',
    description:
      'Live orbital mission coverage, ISS Earth views, and aerospace documentaries via public HLS.',
    streamUrl:
      'https://ntv1.akamaized.net/hls/live/2014075/NASA-NTV1-HLS/master.m3u8',
    fallback: {
      type: 'youtube-playlist',
      playlistId: 'UULA_DiR1FfKNvjuUpBHmylQ',
    },
    featured: true,
    artworkTheme: 'nasa',
  },
  {
    id: 'nickelodeon-live',
    tvgId: 'Nickelodeon.us',
    countryCode: 'US',
    countryName: 'United States',
    name: 'Nickelodeon',
    category: 'Kids',
    sourceType: 'YouTube Playlist',
    network: 'FAST HLS Slot · Official YouTube Uploads',
    description:
      'Kids & animation hub attempting a FAST HLS slot with automatic Cloudflare relay retry and official Nickelodeon YouTube fallback.',
    streamUrl:
      'https://service-stitcher.clusters.pluto.tv/v1/stitch/embed/hls/channel/5ca673e0d0bd6c2689c94ce3/master.m3u8',
    fallback: {
      type: 'youtube-playlist',
      playlistId: 'UU5M_h2S8Ldoc9M6f7B-_m6A',
    },
    featured: true,
    artworkTheme: 'nickelodeon',
  },
  {
    id: 'disney-channel-live',
    tvgId: 'DisneyChannel.us',
    countryCode: 'US',
    countryName: 'United States',
    name: 'Disney Channel',
    category: 'Kids',
    sourceType: 'YouTube Playlist',
    network: 'Official YouTube Programming',
    description:
      'Official Disney Channel YouTube clips, episodes, and shorts with an optional HLS primary slot (not a cable simulcast).',
    streamUrl: 'https://fl1.moveonjoy.com/DISNEY_CHANNEL/index.m3u8',
    fallback: {
      type: 'youtube-playlist',
      playlistId: 'UUktaw9L-f65LzUUdjmCFkbQ',
    },
    featured: true,
    artworkTheme: 'disney',
  },
  {
    id: 'france-24-en',
    tvgId: 'France24English.fr',
    countryCode: 'FR',
    countryName: 'France',
    name: 'France 24 English',
    category: 'News',
    sourceType: 'Live HLS',
    network: 'France Médias Monde · Paris',
    description:
      'Live international current affairs, European culture, and breaking news via HLS with CORS relay and YouTube failover.',
    streamUrl:
      'https://static.france24.com/live/F24_EN_LO_HLS/live_web.m3u8',
    fallback: {
      type: 'youtube-video',
      videoId: 'Ap-UM1O9RBU',
    },
    artworkTheme: 'france24',
  },
  {
    id: 'lofi-girl-radio',
    countryCode: 'FR',
    countryName: 'France',
    name: 'Lofi Girl — Beats 24/7',
    category: 'Animation',
    sourceType: 'Official YouTube',
    network: 'YouTube Live · 24/7',
    description:
      'Continuous animated study room loop with mellow instrumental beats.',
    fallback: {
      type: 'youtube-video',
      videoId: 'jfKfPfyJRdk',
    },
    artworkTheme: 'lofi',
  },
  {
    id: 'cartoon-network-hub',
    countryCode: 'US',
    countryName: 'United States',
    name: 'Cartoon Network',
    category: 'Animation',
    sourceType: 'Official Channel',
    network: 'Official YouTube Hub',
    description:
      'Direct link to the official Cartoon Network YouTube channel for full episodes and marathons.',
    fallback: {
      type: 'youtube-channel-link',
      channelUrl: 'https://www.youtube.com/@cartoonnetwork',
      label: 'Open Official Cartoon Network Channel',
    },
  },
  {
    id: 'blender-open-cinema',
    countryCode: 'NL',
    countryName: 'Netherlands',
    name: 'Open Cinema — Big Buck Bunny',
    category: 'Movies',
    sourceType: 'Live HLS',
    network: 'Multi-Bitrate Adaptive HLS',
    description:
      'Reference 1080p adaptive HLS showcase featuring multi-level quality switching directly in-browser.',
    streamUrl: 'https://test-streams.mux.dev/x36xhzz/x36xhzz.m3u8',
    artworkTheme: 'cinema',
  },
];
