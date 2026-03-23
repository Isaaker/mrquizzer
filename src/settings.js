document.addEventListener('DOMContentLoaded', () => {

    // --- VARIABLES ---
    const modal = document.getElementById('tos-modal');
    const mainApp = document.getElementById('main-app');
    const sourceText = document.getElementById('source-text');
    const fileInput = document.getElementById('file-input');
    const jsonInput = document.getElementById('json-input');
    const jsonStatus = document.getElementById('json-status');
    const btnStart = document.getElementById('btn-start');
    const loadingOverlay = document.getElementById('loading-overlay');
    const loadingText = document.getElementById('loading-text');

    // --- 1. MODAL & TOS CACHE LOGIC ---
    const checkTOSStatus = () => {
        const tosAccepted = localStorage.getItem('mrquizzer_tos_accepted');
        if (tosAccepted === 'true') {
            if (modal) modal.style.display = 'none';
            if (mainApp) mainApp.classList.remove('hidden');
            loadCachedSettings();
        } else {
            if (modal) {
                modal.style.display = 'flex';
                modal.style.opacity = '1';
            }
        }
    };

    const btnAccept = document.getElementById('btn-accept');
    if (btnAccept) {
        btnAccept.addEventListener('click', () => {
            if (!modal) return;
            localStorage.setItem('mrquizzer_tos_accepted', 'true');
            modal.style.opacity = '0';
            setTimeout(() => {
                modal.style.display = 'none';
                if (mainApp) mainApp.classList.remove('hidden');
                loadCachedSettings();
            }, 300);
        });
    }

    const btnDecline = document.getElementById('btn-decline');
    if (btnDecline) {
        btnDecline.addEventListener('click', () => {
            alert('You must accept the TOS to use MrQuizzer.');
            localStorage.removeItem('mrquizzer_tos_accepted');
            window.location.href = 'index.html';
        });
    }

    checkTOSStatus();

    // --- 2. FILE & URL HANDLERS ---
    const btnAttachFile = document.getElementById('btn-attach-file');
    if (btnAttachFile) {
        btnAttachFile.addEventListener('click', () => fileInput.click());
    }

    fileInput.addEventListener('change', async (e) => {
        const file = e.target.files[0];
        if (!file) return;
        if (file.type !== 'application/pdf') {
            alert('Please select a PDF file.');
            fileInput.value = '';
            return;
        }
        if (typeof pdfjsLib === 'undefined') {
            alert('Error: PDF.js library is not loaded.');
            return;
        }

        showLoading(true, 'Reading PDF...');
        try {
            const arrayBuffer = await file.arrayBuffer();
            const pdf = await pdfjsLib.getDocument({ data: arrayBuffer }).promise;
            let fullText = '';
            for (let i = 1; i <= pdf.numPages; i++) {
                const page = await pdf.getPage(i);
                const textContent = await page.getTextContent();
                const pageText = textContent.items.map(item => item.str).join(' ');
                fullText += pageText + '\n';
            }
            sourceText.value = fullText;
            saveCache();
            alert('PDF loaded successfully.');
        } catch (error) {
            console.error(error);
            alert('Error reading the PDF.');
        } finally {
            showLoading(false);
            fileInput.value = '';
        }
    });

    const btnAttachLink = document.getElementById('btn-attach-link');
    if (btnAttachLink) {
        btnAttachLink.addEventListener('click', async () => {
            let url = prompt("Enter the URL (Web):");
            if (!url) return;
            if (!url.startsWith('http://') && !url.startsWith('https://')) url = 'https://' + url;

            showLoading(true, 'Fetching URL content...');
            try {
                const proxyUrl = 'https://api.allorigins.win/get?url=' + encodeURIComponent(url);
                const res = await fetch(proxyUrl);
                const data = await res.json();
                const parser = new DOMParser();
                const doc = parser.parseFromString(data.contents, 'text/html');
                doc.querySelectorAll('script, style, noscript, iframe, svg, nav, footer, header').forEach(el => el.remove());
                let textOnly = (doc.body.textContent || "").replace(/\s+/g, ' ').trim();
                if (textOnly.length < 50) throw new Error('Too little text extracted.');
                sourceText.value = `Content extracted from: ${url}\n\n` + textOnly.slice(0, 200000);
                saveCache();
                alert('Link processed successfully.');
            } catch (err) {
                alert('Error fetching link: ' + err.message);
            } finally {
                showLoading(false);
            }
        });
    }

    // --- 3. SETTINGS & PROMPT GENERATOR ---
    if (sourceText) {
        sourceText.addEventListener('input', saveCache);
    }
    document.querySelectorAll('input, select').forEach(el => {
        el.addEventListener('change', saveCache);
    });

    function getSettings() {
        return {
            language: document.getElementById('set-language')?.value || 'en',
            difficulty: document.getElementById('set-difficulty')?.value || 'medium',
            number_of_questions: parseInt(document.getElementById('set-questions')?.value || '10', 10),
            question_types: getCheckedTypes(),
            include_explanations: !!document.getElementById('set-explanations')?.checked,
            tricky_questions: document.getElementById('set-tricky')?.value === 'Yes',
            attach_additional_documents: document.getElementById('set-attach-docs')?.value === 'Yes',
            allow_ai_own_content: document.getElementById('set-allow-own')?.value === 'Yes',
            timer_mode: document.getElementById('set-timer-mode')?.value || 'stopwatch',
            countdown_limit: parseInt(document.getElementById('set-countdown-limit')?.value || '10', 10),
            distraction_mode: !!document.getElementById('set-distraction-mode')?.checked
        };
    }

    const timerModeSelect = document.getElementById('set-timer-mode');
    const countdownLimitGroup = document.getElementById('countdown-limit-group');
    if (timerModeSelect && countdownLimitGroup) {
        const updateCountdownUI = () => {
            if (timerModeSelect.value === 'countdown') {
                countdownLimitGroup.classList.remove('hidden');
            } else {
                countdownLimitGroup.classList.add('hidden');
            }
        };
        timerModeSelect.addEventListener('change', updateCountdownUI);
        updateCountdownUI();
    }

    function generateFinalPrompt(text, settings) {
    const promptJson = JSON.stringify({ text, settings });
    return `
Prompt for Expert Quiz Generation:
"You are a professional pedagogical expert specialized in creating high-quality, challenging, and educational quizzes. 
Your goal is to transform the provided content into a structured quiz that tests deep understanding, not just surface knowledge.

INPUT DATA (Content and User Preferences):
${promptJson}

STRICT GENERATION RULES:
1. QUANTITY: Generate EXACTLY ${settings.number_of_questions} questions.
2. QUALITY: 
   - Questions must be challenging and relevant to the most important parts of the text.
   - For Multiple Choice (mcq): Create plausible distractors (incorrect answers) that require careful thought.
   - For Fill in the Blanks (fill_blank): Ensure the omitted word is significant and clear from context.
   - Difficulty must match: ${settings.difficulty}.
3. FORMATS: Use ONLY these types: ${settings.question_types.join(', ')}.
4. JSON SCHEMA:
   Each question in the 'questions' array must have:
   - "id": unique number.
   - "type": "mcq" | "true_false" | "short_answer" | "fill_blank".
   - "question": The question text.
   - "options": Array of strings (ONLY for mcq and true_false).
   - "correct_answers": 
      - For mcq/true_false: A single number (the index of the correct option).
      - For short_answer/fill_blank: An array of strings with acceptable correct versions.
   - "explanation": A detailed explanation of why the answer is correct.

FINAL OUTPUT STRUCTURE:
{
  "metadata": ${JSON.stringify(settings)},
  "questions": [
    { "id": 1, "type": "...", "question": "...", "options": [...], "correct_answers": ..., "explanation": "..." },
    ...
  ]
}

CRITICAL OUTPUT REQUIREMENT:
- You MUST return ONLY the Base64 encoded string of the final JSON object.
- DO NOT wrap the output in markdown code blocks.
- DO NOT include any text before or after the Base64 string.
- The result must be a SINGLE, continuous Base64 string.
"`;
}
    

    window.copyPrompt = () => {
        const text = sourceText.value.trim();
        if (!text) return alert('Enter text first.');
        const finalPrompt = generateFinalPrompt(text, getSettings());
        navigator.clipboard.writeText(finalPrompt).then(() => alert('Prompt copied!'));
    };

    window.openPrompt = (selected_ai) => {
        const text = sourceText.value.trim();
        if (!text) return alert('Enter text first.');
        const finalPrompt = generateFinalPrompt(text, getSettings());
        const url = selected_ai === 'chatgpt' 
            ? 'https://chatgpt.com/?q=' + encodeURIComponent(finalPrompt)
            : 'https://www.perplexity.ai/?q=' + encodeURIComponent(finalPrompt);
        window.open(url, '_blank');
    };

    function getCheckedTypes() {
        const checked = [];
        document.querySelectorAll('.checkbox-group input:checked').forEach(cb => checked.push(cb.value));
        return checked.length > 0 ? checked : ['mcq'];
    }

    // --- 4. JSON VALIDATION ---
    jsonInput.addEventListener('input', () => {
        const val = jsonInput.value.trim();
        if (!val) {
            setStatus('Waiting for Base64...', '');
            btnStart.disabled = true;
            btnStart.classList.add('disabled');
            return;
        }

        try {
            let cleanVal = val;
            if (!val.startsWith('{')) {
                try {
                    // Limpiar posibles bloques de markdown del AI, comillas y espacios
                    let base64Match = val.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
                    base64Match = base64Match.replace(/^"+|"+$/g, ''); // Quitar comillas
                    base64Match = base64Match.replace(/[^A-Za-z0-9+/=]/g, ''); // Filtrar caracteres no base64
                    
                    try {
                        const binary = atob(base64Match);
                        const bytes = new Uint8Array(binary.length);
                        for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
                        cleanVal = new TextDecoder().decode(bytes);
                    } catch (e2) {
                        cleanVal = atob(base64Match); // Fallback
                    }
                } catch (e) {
                    const jsonMatch = val.match(/\{[\s\S]*\}/);
                    if (jsonMatch) cleanVal = jsonMatch[0];
                }
            }
            const parsed = JSON.parse(cleanVal);
            if (parsed && parsed.questions && Array.isArray(parsed.questions)) {
                setStatus(`✅ Valid. ${parsed.questions.length} questions.`, 'status-success');
                btnStart.disabled = false;
                btnStart.classList.remove('disabled');
                sessionStorage.setItem('mrquizzer_data', JSON.stringify(parsed));
            } else {
                throw new Error('Missing "questions" array.');
            }
        } catch (e) {
            setStatus('❌ Invalid: ' + e.message, 'status-error');
            btnStart.disabled = true;
            btnStart.classList.add('disabled');
        }
    });

    function setStatus(msg, className) {
        if (!jsonStatus) return;
        jsonStatus.textContent = msg;
        jsonStatus.className = 'status-msg ' + (className || '');
    }

    btnStart.addEventListener('click', () => {
        Object.keys(localStorage).forEach(key => {
            if (key.startsWith('mq_')) localStorage.removeItem(key);
        });
        window.location.href = 'play.html';
    });

    document.getElementById('btn-reset').addEventListener('click', () => {
        if (confirm('Clear everything?')) {
            localStorage.clear();
            sessionStorage.clear();
            location.reload();
        }
    });

    function showLoading(show, text) {
        if (!loadingOverlay) return;
        loadingText.textContent = text || '';
        show ? loadingOverlay.classList.remove('hidden') : loadingOverlay.classList.add('hidden');
    }

    function saveCache() {
        localStorage.setItem('mrquizzer_cache', JSON.stringify({ text: sourceText?.value || '' }));
    }

    function loadCachedSettings() {
        const cached = localStorage.getItem('mrquizzer_cache');
        if (cached) {
            try {
                const data = JSON.parse(cached);
                if (data.text && sourceText) sourceText.value = data.text;
            } catch(e) {}
        }
    }
});