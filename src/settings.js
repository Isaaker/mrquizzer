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
        return `
Create a quiz based on this content:
"${text}"

RULES:
1. Number of questions: ${settings.number_of_questions}
2. Difficulty: ${settings.difficulty}
3. Types: ${settings.question_types.join(', ')}
4. Language: ${settings.language || 'en'}
5. Include Explanations: ${settings.include_explanations ? 'Yes' : 'No'}
6. Tricky Questions: ${settings.tricky_questions ? 'Yes' : 'No'}
7. Allow AI's own knowledge: ${settings.allow_ai_own_content ? 'Yes' : 'STRICTLY restrict to the provided text'}
8. FORMAT (CRITICAL): 
   - Return a JSON object with a single "questions" array.
   - For "correct_answers" AND "explanation", you MUST use Base64 encoding.
   - ALL other fields (question, options) must be PLAIN TEXT.
   - Do not include explanations if explanations are not required in the rules, just ommit the explanation part from the JSON.

EXAMPLE JSON STRUCTURE:
{
  "questions": [
    {
      "id": 1,
      "type": "mcq",
      "question": "Plain text question?",
      "options": ["A", "B", "C"],
      "correct_answers": "MA==",
      "explanation": "UGxhaW4gdGV4dCBleHBsYW5hdGlvbiBoZXJlLg=="
    }
  ]
}

OUTPUT: Return ONLY the JSON. No markdown, no extra text.
"`;
    }


    window.copyPrompt = () => {
        const text = sourceText.value.trim();
        if (!text) return alert('Enter text first.');
        const finalPrompt = generateFinalPrompt(text, getSettings());
        localStorage.setItem('mrquizzer_last_prompt', finalPrompt); // Save full prompt
        navigator.clipboard.writeText(finalPrompt).then(() => alert('Prompt copied!'));
    };

    window.openPrompt = (selected_ai) => {
        const text = sourceText.value.trim();
        if (!text) return alert('Enter text first.');
        const finalPrompt = generateFinalPrompt(text, getSettings());
        localStorage.setItem('mrquizzer_last_prompt', finalPrompt); // Save full prompt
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
            setStatus('Waiting for Quiz Data...', '');
            btnStart.disabled = true;
            btnStart.classList.add('disabled');
            return;
        }

        try {
            let cleanVal = val;

            // 1. Intentar decodificar como Base64 completo (compatibilidad o si el AI falla)
            try {
                let cleaned = val.replace(/```[a-z]*\n?/g, '').replace(/```/g, '').trim();
                cleaned = cleaned.replace(/^"+|"+$/g, '').replace(/\s/g, ''); // Quitar espacios

                if (cleaned.length >= 4 && /^[A-Za-z0-9+/=]+$/.test(cleaned)) {
                    const binary = atob(cleaned);
                    const bytes = new Uint8Array(binary.length);
                    for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);

                    try {
                        cleanVal = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
                    } catch (e) {
                        cleanVal = new TextDecoder('iso-8859-1').decode(bytes);
                    }
                }
            } catch (e) {
                // 2. Fallback: buscar cualquier bloque JSON { ... }
                const jsonMatch = val.match(/\{[\s\S]*\}/);
                if (jsonMatch) cleanVal = jsonMatch[0];
            }

            const parsed = JSON.parse(cleanVal);
            if (parsed && parsed.questions && Array.isArray(parsed.questions)) {
                // Incluir todo el contexto en el objeto guardado
                const fullData = {
                    metadata: getSettings(),
                    questions: parsed.questions,
                    source_context: sourceText?.value || localStorage.getItem('mrquizzer_source_context') || "",
                    last_prompt: localStorage.getItem('mrquizzer_last_prompt') || ""
                };
                setStatus(`✅ Valid. ${parsed.questions.length} questions found.`, 'status-success');
                btnStart.disabled = false;
                btnStart.classList.remove('disabled');
                sessionStorage.setItem('mrquizzer_data', JSON.stringify(fullData));
            } else {
                throw new Error('Missing "questions" array.');
            }
        } catch (e) {
            setStatus('❌ Error: ' + e.message, 'status-error');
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
        const source = sourceText?.value || '';
        // Si hay texto en el area de origen, guardarlo para regenerar como fallback
        if (source) localStorage.setItem('mrquizzer_source_context', source);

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
            } catch (e) { }
        }
    }
});