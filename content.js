(function() {
  class UniversalContentExtractor {
    constructor() {
      this.url = window.location.href;
      this.isYouTube = this.url.includes('youtube.com/watch') || this.url.includes('youtu.be/');
    }

    async extractContent() {
      if (this.isYouTube) {
        const transcript = await this.getYouTubeTranscript();
        return {
          type: 'youtube',
          content: transcript,
          url: this.url,
          title: document.title.replace(' - YouTube', ''),
          hasTranscript: !transcript.includes('VIDEO DESCRIPTION:')
        };
      }

      return {
        type: 'webpage',
        content: this.getWebPageText(),
        url: this.url,
        title: document.title
      };
    }

    async getYouTubeTranscript() {
      try {
        const transcript = await this.fetchFromInnertube();
        if (transcript) return transcript;
      } catch (e) {
        // Silent fail, try next method
      }

      try {
        const transcript = await this.fetchFromPageSource();
        if (transcript) return transcript;
      } catch (e) {
        // Silent fail, try fallback
      }

      return await this.getFallbackContent();
    }

    async fetchFromInnertube() {
      const videoId = new URLSearchParams(window.location.search).get('v');
      if (!videoId) return null;

      try {
        const html = document.documentElement.innerHTML;
        const apiKey = html.match(/"INNERTUBE_API_KEY":"(.*?)"/)?.[1];
        
        if (!apiKey) return null;

        const clientVersion = html.match(/"clientVersion":"(.*?)"/)?.[1] || '2.20230920.00.00';

        const response = await fetch(`https://www.youtube.com/youtubei/v1/player?key=${apiKey}`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            videoId: videoId,
            context: {
              client: {
                clientName: "WEB",
                clientVersion: clientVersion
              }
            }
          })
        });

        if (!response.ok) return null;
        
        const data = await response.json();
        return await this.processCaptions(data);

      } catch (e) {
        return null;
      }
    }

    async fetchFromPageSource() {
      const scripts = document.querySelectorAll('script');
      for (const script of scripts) {
        if (script.textContent.includes('ytInitialPlayerResponse')) {
          const match = script.textContent.match(/ytInitialPlayerResponse\s*=\s*({.+?});/s);
          if (match) {
            try {
              const data = JSON.parse(match[1]);
              const transcript = await this.processCaptions(data);
              if (transcript) return transcript;
            } catch (e) {}
          }
        }
      }
      return null;
    }

    async processCaptions(data) {
      const tracks = data?.captions?.playerCaptionsTracklistRenderer?.captionTracks;
      
      if (tracks?.length) {
        const track = tracks.find(t => t.languageCode === 'en') || tracks[0];
        const res = await fetch(track.baseUrl + '&fmt=json3');
        const json = await res.json();
        return this.formatTranscript(json);
      }
      return null;
    }

    formatTranscript(data) {
      if (!data?.events) return '';
      
      return data.events.reduce((acc, event) => {
        if (event.segs) {
          const text = event.segs.map(s => s.utf8).join('');
          const start = Math.floor((event.tStartMs || 0) / 1000);
          const min = Math.floor(start / 60);
          const sec = (start % 60).toString().padStart(2, '0');
          return acc + `[${min}:${sec}] ${text}\n`;
        }
        return acc;
      }, '');
    }

    async getFallbackContent() {
      const selectors = [
        '#description-inline-expander',
        '#description',
        'ytd-video-secondary-info-renderer #description'
      ];
      
      let description = '';
      for (const sel of selectors) {
        const el = document.querySelector(sel);
        if (el) {
          description = el.innerText;
          break;
        }
      }
      
      let comments = '';
      const threads = document.querySelectorAll('ytd-comment-thread-renderer');
      const count = Math.min(5, threads.length);
        
      for (let i = 0; i < count; i++) {
        const text = threads[i]?.querySelector('#content-text')?.innerText;
        if (text?.trim()) {
          comments += `Comment ${i + 1}: ${text.substring(0, 150)}...\n`;
        }
      }
      
      return `VIDEO DESCRIPTION:\n${description}\n\nTOP COMMENTS:\n${comments}`;
    }

    getWebPageText() {
      const clone = document.body.cloneNode(true);
      const ignore = [
        'nav', 'footer', 'header', 'aside', 'script', 'style', 'iframe', 
        '.ad', '.advertisement', '.navbar', '.menu', '.sidebar', 
        '.social-share', '.comments', '.related-posts', '.newsletter'
      ];
      
      ignore.forEach(sel => clone.querySelectorAll(sel).forEach(el => el.remove()));
      
      const text = (clone.innerText || clone.textContent)
        .replace(/\s+/g, ' ')
        .trim();
        
      return text.split(' ').slice(0, 20000).join(' ');
    }
  }

  chrome.runtime.onMessage.addListener((req, sender, sendResponse) => {
    const extractor = new UniversalContentExtractor();

    if (req.action === 'extractContent') {
      extractor.extractContent()
        .then(content => sendResponse({ success: true, content }))
        .catch(err => sendResponse({ success: false, error: err.message }));
      return true;
    }
    
    if (req.action === 'seekToTime' && extractor.isYouTube) {
      const video = document.querySelector('video');
      if (video) {
        video.currentTime = req.time;
        video.play();
      }
    }
  });

})();
