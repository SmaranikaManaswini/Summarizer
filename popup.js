import { StreamingSummarizer } from './lib/streaming-ui.js';


class UniversalSummarizer {
    constructor() {
        this.streamer = new StreamingSummarizer(
            document.getElementById('summary-output'),
            null,
            () => {
                document.getElementById('summary-placeholder').style.display = 'none';
                document.getElementById('summary-output').style.display = 'block';
            }
        );

        // Bind all methods to the current instance
        this.initialize = this.initialize.bind(this);
        this.setupEventListeners = this.setupEventListeners.bind(this);
        this.saveApiKeys = this.saveApiKeys.bind(this);
        this.loadApiKeys = this.loadApiKeys.bind(this);
        this.generateSummary = this.generateSummary.bind(this);
        this.callGeminiAPIStreaming = this.callGeminiAPIStreaming.bind(this);
        this.callOpenAIAPIStreaming = this.callOpenAIAPIStreaming.bind(this);
        this.buildPrompt = this.buildPrompt.bind(this);
        this.addTimestampLinks = this.addTimestampLinks.bind(this);
        this.addTimestampHandlers = this.addTimestampHandlers.bind(this);
        this.exportToPDF = this.exportToPDF.bind(this);
        this.copySummaryToClipboard = this.copySummaryToClipboard.bind(this);
        this.updateTokenInfo = this.updateTokenInfo.bind(this);
        this.showStatus = this.showStatus.bind(this);
        this.showProgress = this.showProgress.bind(this);

        this.initialize();
        this.loadApiKeys();
    }

    initialize() {
        document.getElementById('summary-output').style.display = 'none';
        document.getElementById('summary-placeholder').style.display = 'block';
        const placeholderTextElement = document.getElementById('summary-placeholder').querySelector('p.placeholder');
        if (placeholderTextElement) {
            placeholderTextElement.innerHTML = 'Your summary will appear here<span class="dots">...</span>';
        }
        this.setupEventListeners();
        this.streamer.clear();
    }

    setupEventListeners() {
        document.getElementById('summarize-btn').addEventListener('click', () => {
            this.generateSummary();
        });

        document.getElementById('export-pdf').addEventListener('click', () => {
            this.exportToPDF();
        });

        document.getElementById('copy-summary-btn').addEventListener('click', () => {
            this.copySummaryToClipboard();
        });

        document.getElementById('add-api-key-btn').addEventListener('click', () => {
            const container = document.getElementById('api-keys-container');
            container.style.display = container.style.display === 'none' ? 'block' : 'none';
        });

        document.getElementById('save-api-key-btn').addEventListener('click', () => {
            this.saveApiKeys();
        });

        this.setupPasswordToggle();
    }

    setupPasswordToggle() {
        document.querySelectorAll('.toggle-password').forEach(toggle => {
            toggle.addEventListener('click', () => {
                const input = toggle.previousElementSibling;
                if (input.type === 'password') {
                    input.type = 'text';
                    toggle.textContent = 'visibility'; // Open eye icon
                } else {
                    input.type = 'password';
                    toggle.textContent = 'visibility_off'; // Closed eye icon
                }
            });
        });
    }

    async saveApiKeys() {
        const geminiKey = document.getElementById('gemini-api-key').value.trim();
        const openaiKey = document.getElementById('openai-api-key').value.trim();
        const errorMsg = document.getElementById('api-key-error-msg');

        if (!geminiKey && !openaiKey) {
            errorMsg.textContent = 'Please enter at least one API Key.';
            errorMsg.style.display = 'block';
            return;
        } else {
            errorMsg.style.display = 'none';
        }

        await chrome.storage.local.set({
            geminiApiKey: geminiKey,
            openaiApiKey: openaiKey,
            isApiKeyValid: true
        });

        const addKeyBtn = document.getElementById('add-api-key-btn');
        addKeyBtn.classList.add('api-key-saved');
        addKeyBtn.textContent = 'Your API Key Has Been Added';
        this.showStatus('API Keys saved!', 'success');
        document.getElementById('api-keys-container').style.display = 'none';
    }

    async loadApiKeys() {
        const keys = await chrome.storage.local.get(['geminiApiKey', 'openaiApiKey', 'isApiKeyValid']);
        if ((keys.geminiApiKey || keys.openaiApiKey) && keys.isApiKeyValid !== false) {
            const addKeyBtn = document.getElementById('add-api-key-btn');
            addKeyBtn.classList.add('api-key-saved');
            addKeyBtn.textContent = 'Your API Key Has Been Added';
        }
        if (keys.geminiApiKey) {
            document.getElementById('gemini-api-key').value = keys.geminiApiKey;
        }
        if (keys.openaiApiKey) {
            document.getElementById('openai-api-key').value = keys.openaiApiKey;
        }
    }

    async generateSummary() {
        const placeholder = document.getElementById('summary-placeholder');
        const output = document.getElementById('summary-output');

        output.style.display = 'none';
        placeholder.style.display = 'block';
        placeholder.classList.add('generating');
        const placeholderTextElement = placeholder.querySelector('p.placeholder');
        if (placeholderTextElement) {
            placeholderTextElement.innerHTML = 'Thinking and Generating Response<span class="dots"><span>.</span><span>.</span><span>.</span></span>';
        }

        const keys = await chrome.storage.local.get(['geminiApiKey', 'openaiApiKey']);
        let apiKey;
        let apiProvider;

        if (keys.geminiApiKey) {
            apiKey = keys.geminiApiKey;
            apiProvider = 'gemini';
        } else if (keys.openaiApiKey) {
            apiKey = keys.openaiApiKey;
            apiProvider = 'openai';
        }

        if (!apiKey) {
            this.showStatus('Please add an API key.', 'error');
            placeholder.classList.remove('generating');
            if (placeholderTextElement) {
                placeholderTextElement.innerHTML = 'Your summary will appear here<span class="dots">...</span>';
            }
            return;
        }

        this.showStatus('Extracting content from page...', 'info');
        this.showProgress(true);
        this.streamer.clear();

        try {
            const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
            
            await chrome.scripting.executeScript({
                target: { tabId: tab.id },
                files: ['content.js']
            });

            const extraction = await chrome.tabs.sendMessage(tab.id, { 
                action: 'extractContent' 
            });
            
            if (!extraction.success) {
                throw new Error(extraction.error || 'Failed to extract content');
            }
            
            this.currentContent = extraction.content;
            this.updateTokenInfo(extraction.content.content);
            this.showStatus('Generating AI summary...', 'info');
            
            if (apiProvider === 'gemini') {
                await this.callGeminiAPIStreaming(extraction.content, apiKey);
            } else if (apiProvider === 'openai') {
                await this.callOpenAIAPIStreaming(extraction.content, apiKey);
            }
            
            document.getElementById('export-pdf').disabled = false;
            document.getElementById('copy-summary-btn').disabled = false;
            this.showStatus('Summary generated successfully!', 'success');
            
        } catch (error) {
            console.error('Summary generation failed:', error);
            this.showStatus(`Error: ${error.message}`, 'error');
        } finally {
            this.showProgress(false);
            placeholder.classList.remove('generating');
            if (placeholderTextElement) {
                placeholderTextElement.innerHTML = 'Your summary will appear here<span class="dots">...</span>';
            }
        }
    }

    async callGeminiAPIStreaming(content, apiKey) {
        const summaryLength = document.querySelector('input[name="summary-length"]:checked').value;
        this.streamer.setSummaryLength(summaryLength);
        const prompt = this.buildPrompt(content, summaryLength);

        const response = await fetch(
            `https://generativelanguage.googleapis.com/v1/models/gemini-2.5-flash:streamGenerateContent?key=${apiKey}`,
            {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    contents: [{ parts: [{ text: prompt }] }],
                    generationConfig: {
                        temperature: 0.7,
                        maxOutputTokens: 10000,
                    }
                })
            }
        );

        if (!response.ok) {
            const errorData = await response.json();
            await chrome.storage.local.set({ isApiKeyValid: false });
            const addKeyBtn = document.getElementById('add-api-key-btn');
            addKeyBtn.classList.remove('api-key-saved');
            addKeyBtn.textContent = 'Add Your API Key';
            throw new Error(errorData.error?.message || 'API request failed');
        }
        
        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullSummary = ''; 

        this.streamer.isStreaming = true;

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            let startIdx = buffer.indexOf('{');
            while (startIdx !== -1) {
                let bracketCount = 0;
                let endIdx = -1;

                for (let i = startIdx; i < buffer.length; i++) {
                    if (buffer[i] === '{') bracketCount++;
                    else if (buffer[i] === '}') bracketCount--;

                    if (bracketCount === 0) {
                        endIdx = i;
                        break;
                    }
                }

                if (endIdx !== -1) {
                    const jsonStr = buffer.substring(startIdx, endIdx + 1);
                    try {
                        const jsonObj = JSON.parse(jsonStr);
                        const text = jsonObj.candidates?.[0]?.content?.parts?.[0]?.text || '';
                        fullSummary += text; 
                        this.streamer.appendText(text);
                    } catch (e) {
                        console.error("Partial JSON parse error", e);
                    }
                    buffer = buffer.substring(endIdx + 1);
                    startIdx = buffer.indexOf('{');
                } else {
                    break;
                }
            }
        }

        this.streamer.isStreaming = false;
        this.currentSummary = fullSummary;
        this.streamer.render();

        if (this.currentContent.type === 'youtube') {
            const outputElement = document.getElementById('summary-output');
            const finalHtmlWithTimestamps = this.addTimestampLinks(outputElement.innerHTML);
            outputElement.innerHTML = finalHtmlWithTimestamps;
            this.addTimestampHandlers();
        }
    }

    async callOpenAIAPIStreaming(content, apiKey) {
        const summaryLength = document.querySelector('input[name="summary-length"]:checked').value;
        this.streamer.setSummaryLength(summaryLength);
        const prompt = this.buildPrompt(content, summaryLength, 'openai');

        const response = await fetch('https://api.openai.com/v1/chat/completions', {
            method: 'POST',
            headers: {
                'Content-Type': 'application/json',
                'Authorization': `Bearer ${apiKey}`
            },
            body: JSON.stringify({
                model: 'gpt-3.5-turbo', // Or gpt-4, depending on preference/access
                messages: prompt,
                stream: true,
                temperature: 0.7,
                max_tokens: 1000,
            })
        });

        if (!response.ok) {
            const errorData = await response.json();
            await chrome.storage.local.set({ isApiKeyValid: false });
            const addKeyBtn = document.getElementById('add-api-key-btn');
            addKeyBtn.classList.remove('api-key-saved');
            addKeyBtn.textContent = 'Add Your API Key';
            throw new Error(errorData.error?.message || 'OpenAI API request failed');
        }

        const reader = response.body.getReader();
        const decoder = new TextDecoder();
        let buffer = '';
        let fullSummary = '';

        this.streamer.isStreaming = true;

        while (true) {
            const { value, done } = await reader.read();
            if (done) break;

            buffer += decoder.decode(value, { stream: true });

            // Process buffer line by line (OpenAI streams with 'data: ' prefix)
            const lines = buffer.split('\n');
            buffer = lines.pop(); // Keep the last, potentially incomplete line in buffer

            for (const line of lines) {
                if (line.startsWith('data: ')) {
                    const jsonStr = line.substring(6);
                    if (jsonStr === '[DONE]') {
                        this.streamer.isAnimating = false;
                        break;
                    }
                    try {
                        const jsonObj = JSON.parse(jsonStr);
                        const text = jsonObj.choices?.[0]?.delta?.content || '';
                        fullSummary += text;
                        this.streamer.appendText(text);
                    } catch (e) {
                        console.error("Partial JSON parse error for OpenAI", e, jsonStr);
                    }
                }
            }
        }

        this.streamer.isStreaming = false;
        this.streamer.render();

        if (this.currentContent.type === 'youtube') {
            const outputElement = document.getElementById('summary-output');
            const finalHtmlWithTimestamps = this.addTimestampLinks(outputElement.innerHTML);
            outputElement.innerHTML = finalHtmlWithTimestamps;
            this.addTimestampHandlers();
        }
    }
        
    buildPrompt(content, length, apiProvider = 'gemini') {
        let systemMessage = `Please summarize the following ${content.type === 'youtube' ? 'YouTube video content' : 'web page'}:`;
        let userMessage = `"${content.content.substring(0, 50000)}"\n\n`;
        
        switch (length) {
            case '5':
                userMessage += 'Provide the summary in exactly 5 bullet points.\n';
                break;
            case '10':
                userMessage += 'Provide the summary in exactly 10 bullet points.\n';
                break;
            case 'scientific':
                userMessage += 'Provide a detailed, structured summary of this scientific article, including background, methodology, results, and conclusions.\n';
                break;
            default:
                userMessage += 'Provide a comprehensive, detailed summary with sections.\n';
                break;
        }
        
        userMessage += 'Make the most important information bold using markdown (e.g., **this is important**).\n';

        if (content.type === 'youtube' && content.hasTranscript) {
            userMessage += 'Include relevant timestamps from the transcript in format [MM:SS].\n';
        }
        
        if (content.type === 'youtube' && !content.hasTranscript) {
            userMessage += 'Note: No transcript was found. This summary is based on video description and comments.\n';
        }

        if (apiProvider === 'openai') {
            return [
                { role: 'system', content: systemMessage },
                { role: 'user', content: userMessage }
            ];
        } else { // Gemini
            return systemMessage + '\n\n' + userMessage;
        }
    }

    addTimestampLinks(text) {
        return text.replace(/\[(\d{1,2}):(\d{2})\]/g, 
            '<span class="timestamp" data-minutes="$1" data-seconds="$2">[$1:$2]</span>');
    }

    addTimestampHandlers() {
        document.querySelectorAll('.timestamp').forEach(timestamp => {
            timestamp.addEventListener('click', async (e) => {
                const minutes = parseInt(e.target.dataset.minutes, 10);
                const seconds = parseInt(e.target.dataset.seconds, 10);
                const totalSeconds = (minutes * 60) + seconds;
                
                const [tab] = await chrome.tabs.query({ active: true, currentWindow: true });
                chrome.tabs.sendMessage(tab.id, {
                    action: 'seekToTime',
                    time: totalSeconds
                });
            });
        });
    }

    copySummaryToClipboard() {
        const summaryOutput = document.getElementById('summary-output');
        if (summaryOutput && summaryOutput.innerText) {
            navigator.clipboard.writeText(summaryOutput.innerText)
                .then(() => this.showStatus('Summary copied to clipboard!', 'success'))
                .catch(err => {
                    console.error('Failed to copy summary: ', err);
                    this.showStatus('Failed to copy summary.', 'error');
                });
        } else {
            this.showStatus('No summary to copy.', 'error');
        }
    }

    async exportToPDF() {
        if (!this.currentSummary) {
            this.showStatus('No summary to export', 'error');
            return;
        }
        
        try {
            const doc = new jspdf.jsPDF({
                orientation: 'portrait',
                unit: 'mm',
                format: 'a4'
            });

            const pageWidth = doc.internal.pageSize.getWidth();
            const pageHeight = doc.internal.pageSize.getHeight();
            const margin = 20;
            const maxLineWidth = pageWidth - margin * 2;
            let y;

            // Load logo
            const response = await fetch('icons/lg.jpg');
            const blob = await response.blob();
            const reader = new FileReader();
            const dataUrl = await new Promise(resolve => {
                reader.onload = () => resolve(reader.result);
                reader.readAsDataURL(blob);
            });

            const addHeader = () => {
                const logoSize = 20; // Increased logo size
                const textMargin = 5;
                const titleY = 20; // Adjusted for better vertical alignment
                const titleX = margin + logoSize + textMargin;
            
                // Add Logo
                doc.addImage(dataUrl, 'JPEG', margin, 10, logoSize, logoSize);
                // Add "Glokal AI" text below the logo
                doc.setFontSize(14); // Increased font size
                doc.setFont(undefined, 'bold');
                doc.text('Glokal AI', margin + (logoSize / 2), 10 + logoSize + 5, { align: 'center' }); // Adjusted y position
                doc.setFont(undefined, 'normal');

                // Add Title (right-aligned)
                doc.setFontSize(22); // Increased font size
                doc.setFont(undefined, 'bold'); // Make it bold
                const title = 'Summarize AI Kit';
                const titleWidth = doc.getStringUnitWidth(title) * doc.getFontSize() / doc.internal.scaleFactor;
                doc.text(title, pageWidth - margin - titleWidth, titleY);
                doc.setFont(undefined, 'normal'); // Reset font style to normal for subsequent text
            
                // Add subtitle lines with more spacing
                doc.setFontSize(10);
                let subtitleY = titleY + 30; // Increased spacing
            
                // Handle URL wrapping
                const sourceText = `Source: ${this.currentContent.url}`;
                const sourceLines = doc.splitTextToSize(sourceText, maxLineWidth);
                sourceLines.forEach(line => {
                    doc.text(line, margin, subtitleY);
                    subtitleY += 5; // Adjust line height
                });

                subtitleY += 5; // Add extra space
            
                doc.text(`Generated: ${new Date().toLocaleString()}`, margin, subtitleY);
                subtitleY += 7;
                doc.text(`Content Type: ${this.currentContent.type.toUpperCase()}`, margin, subtitleY);
                return subtitleY + 10;
            };

            y = addHeader();
            
            doc.setFontSize(12);

            // Process summary for numbering
            let summaryForPdf = this.currentSummary;
            const summaryLength = document.querySelector('input[name="summary-length"]:checked').value;
            if (summaryLength === '5' || summaryLength === '10') {
                const bulletRegex = /^([•*-])\s*/;
                let pointCounter = 1;
                summaryForPdf = this.currentSummary.split('\n').map(line => {
                    if (bulletRegex.test(line)) {
                        return `${pointCounter++}. ${line.replace(bulletRegex, '')}`;
                    }
                    return line;
                }).join('\n');
            }

            const lines = doc.splitTextToSize(summaryForPdf, maxLineWidth);

            lines.forEach(line => {
                if (y > pageHeight - margin) {
                    doc.addPage();
                    y = addHeader(); // Add header to new page
                }
                doc.text(line, margin, y);
                y += 7; // Adjust line height as needed
            });
            
            const filename = `summary_${Date.now()}.pdf`;
            doc.save(filename);
            
            this.showStatus(`PDF exported as ${filename}`, 'success');
            
        } catch (error) {
            console.error('PDF export error:', error);
            this.showStatus('PDF export failed.', 'error');
        }
    }

    updateTokenInfo(text) {
        const tokenInfo = document.getElementById('token-info');
        if (!tokenInfo) return;
        const wordCount = text.split(/\s+/).length;
        const estimatedTokens = Math.ceil(wordCount * 1.3);
        
        tokenInfo.innerHTML = `
            📊 ${wordCount.toLocaleString()} words | 
            ~${estimatedTokens.toLocaleString()} tokens
        `;
    }

    showStatus(message, type = 'info') {
        const statusBar = document.getElementById('status-bar');
        if (!statusBar) return;
        statusBar.style.display = 'block'; // Make the status bar visible
        statusBar.textContent = message;
        statusBar.className = `status-bar ${type}`;
        
        if (type === 'success') {
            setTimeout(() => {
                statusBar.textContent = '';
                statusBar.className = 'status-bar';
                statusBar.style.display = 'none'; // Hide it again after success
            }, 3000);
        }
    }

    showProgress(show) {
        const progressBar = document.getElementById('progress-bar');
        if (!progressBar) return;
        progressBar.style.display = show ? 'block' : 'none';
        
        if (show) {
            progressBar.innerHTML = '<div class="progress-fill"></div>';
        }
    }
}

document.addEventListener('DOMContentLoaded', () => {
    new UniversalSummarizer();
});
