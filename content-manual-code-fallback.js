const YouTube = {
  isMsgVideo: () => window.location.href.includes('youtube.com/watch'),

  async getTranscript() {
    try {
      let data = window.ytInitialPlayerResponse;

      if (!data) {
        const script = Array.from(document.querySelectorAll('script'))
          .find(s => s.textContent?.includes('ytInitialPlayerResponse'));
        
        if (script) {
          const match = script.textContent.match(/ytInitialPlayerResponse\s*=\s*({.+?});/);
          if (match) data = JSON.parse(match[1]);
        }
      }

      if (!data) data = await this.fetchConfig();
      if (!data) throw new Error('No player response found');

      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      if (!tracks?.length) return null;

      const track = tracks.find(t => t.languageCode === 'en') || tracks[0];
      const res = await fetch(`${track.baseUrl}&fmt=json3`);
      const json = await res.json();
      
      return this.parse(json);

    } catch (e) {
      console.warn('Transcript failed, falling back to description', e);
      return this.getFallback();
    }
  },

  async fetchConfig() {
    const html = document.documentElement.innerHTML;
    const key = html.match(/"INNERTUBE_API_KEY":"(.*?)"/)?.[1];
    const ctx = html.match(/"INNERTUBE_CONTEXT":\s*({.*?})/)?.[1];
    
    if (!key || !ctx) return null;

    const res = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${key}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        videoId: new URLSearchParams(window.location.search).get('v'),
        context: JSON.parse(ctx)
      })
    });

    return res.json();
  },

  parse(json) {
    if (!json.events) return '';
    return json.events
      .filter(e => e.segs)
      .map(e => {
        const text = e.segs.map(s => s.utf8).join('').replace(/\n/g, ' ');
        const time = new Date((e.tStartMs || 0)).toISOString().substr(14, 5);
        return `[${time}] ${text}`;
      })
      .join('\n');
  },

  getFallback() {
    const el = document.querySelector('#description-inline-expander, #description');
    return {
      title: document.title.replace(' - YouTube', ''),
      description: el?.innerText || 'No description available'
    };
  }
};

const Page = {
  extract() {
    const root = document.querySelector('article, main') || document.body;
    const clone = root.cloneNode(true);
    
    const ignore = [
      'script', 'style', 'noscript', 'iframe', 'svg', 'nav', 
      'footer', 'header', 'aside', '.ad', '#comments', '[role="complementary"]'
    ];
    
    clone.querySelectorAll(ignore.join(',')).forEach(el => el.remove());

    return (clone.innerText || clone.textContent)
      .replace(/[\n\r]+/g, '\n')
      .replace(/\s{2,}/g, ' ')
      .trim();
  }
};

chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
  if (req.action !== 'extract') return;

  (async () => {
    try {
      const isYT = YouTube.isMsgVideo();
      const content = isYT ? await YouTube.getTranscript() : Page.extract();

      sendResponse({
        success: true,
        data: {
          url: window.location.href,
          title: document.title,
          type: isYT ? 'youtube' : 'webpage',
          content
        }
      });
    } catch (e) {
      sendResponse({ success: false, error: e.message });
    }
  })();
  
  return true; 
});
