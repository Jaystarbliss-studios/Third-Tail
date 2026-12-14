import type { Channel } from '../types/channel';

/**
 * Third Tail curated Featured lineup so the homepage opens immediately with
 * reliable global live HLS channels (including English, German, French, and Arabic
 * international public broadcasts, plus Nickelodeon & Disney typed fallbacks).
 * Main global categories (Sports, Documentary, News, Kids, Animation, Movies)
 * dynamically load daily-updated feeds from iptv-org via /api/category-feed.
 */
export const DEMO_KIDS_M3U_URL =
  'https://iptv-org.github.io/iptv/categories/kids.m3u';

export const BUILTIN_CHANNELS: Channel[] = [
  {
    id: 'dw-news-en',
    channelNumber: 101,
    tvgId: 'DWEnglish.de',
    countryCode: 'DE',
    countryName: 'Germany',
    language: 'English',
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
    channelNumber: 102,
    tvgId: 'AlJazeeraEnglish.qa',
    countryCode: 'QA',
    countryName: 'Qatar',
    language: 'English',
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
    channelNumber: 103,
    tvgId: 'RedBullTV.at',
    countryCode: 'AT',
    countryName: 'Austria',
    language: 'English',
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
    channelNumber: 104,
    tvgId: 'NASATV.us',
    countryCode: 'US',
    countryName: 'United States',
    language: 'English',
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
    channelNumber: 105,
    tvgId: 'Nickelodeon.us',
    countryCode: 'US',
    countryName: 'United States',
    language: 'English',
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
    channelNumber: 106,
    tvgId: 'DisneyChannel.us',
    countryCode: 'US',
    countryName: 'United States',
    language: 'English',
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
    channelNumber: 107,
    tvgId: 'France24English.fr',
    countryCode: 'FR',
    countryName: 'France',
    language: 'English',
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
    id: 'dw-deutsch',
    channelNumber: 108,
    tvgId: 'DWDeutsch.de',
    countryCode: 'DE',
    countryName: 'Germany',
    language: 'German',
    name: 'DW Deutsch',
    category: 'News',
    sourceType: 'Live HLS',
    network: 'Deutsche Welle · Berlin',
    description:
      'Live German-language international news, culture, and European analysis directly from Deutsche Welle.',
    streamUrl:
      'https://dwamdstream102.akamaized.net/hls/live/2015525/dwstream102/index.m3u8',
    fallback: {
      type: 'youtube-channel-link',
      channelUrl: 'https://www.youtube.com/@dwdeutsch',
      label: 'Open Official DW Deutsch Channel',
    },
    artworkTheme: 'france24',
  },
  {
    id: 'africanews-fr',
    channelNumber: 109,
    tvgId: 'AfricanewsFrench.cg',
    countryCode: 'FR',
    countryName: 'France',
    language: 'French',
    name: 'Africanews Français',
    category: 'News',
    sourceType: 'Live HLS',
    network: 'Euronews · Lyon',
    description:
      'Actualités internationales et africaines en direct en français diffusées en HLS public.',
    streamUrl:
      'https://cdn-euronews.akamaized.net/live/eds/africanews-fr/25050/index.m3u8',
    fallback: {
      type: 'youtube-channel-link',
      channelUrl: 'https://www.youtube.com/@africanewsfr',
      label: 'Open Official Africanews Français Channel',
    },
    artworkTheme: 'france24',
  },
  {
    id: 'al-jazeera-ar',
    channelNumber: 110,
    tvgId: 'AlJazeeraArabic.qa',
    countryCode: 'QA',
    countryName: 'Qatar',
    language: 'Arabic',
    name: 'Al Jazeera Arabic',
    category: 'News',
    sourceType: 'Live HLS',
    network: 'Al Jazeera Media Network · Doha',
    description:
      '24/7 live Arabic-language international news coverage and studio broadcasts via free-to-air HLS.',
    streamUrl: 'https://live-hls-apps-aja-fa.getaj.net/AJA/index.m3u8',
    fallback: {
      type: 'youtube-channel-link',
      channelUrl: 'https://www.youtube.com/@aljazeera',
      label: 'Open Official Al Jazeera Arabic Channel',
    },
    artworkTheme: 'aljazeera',
  },
  {
    id: 'lofi-girl-radio',
    channelNumber: 111,
    countryCode: 'FR',
    countryName: 'France',
    language: 'English',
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
    channelNumber: 112,
    countryCode: 'US',
    countryName: 'United States',
    language: 'English',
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
    channelNumber: 113,
    countryCode: 'NL',
    countryName: 'Netherlands',
    language: 'English',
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
