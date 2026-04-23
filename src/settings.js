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

    const groqModal = document.getElementById('groq-modal');
    const groqApiKeyInput = document.getElementById('groq-api-key');
    const groqModelSelect = document.getElementById('groq-model');
    const groqSaveSession = document.getElementById('groq-save-session');
    const groqStatus = document.getElementById('groq-status');
    const groqUsageBar = document.getElementById('groq-usage-bar');
    const groqUsageLabel = document.getElementById('groq-usage-label');
    const btnVerifyGroq = document.getElementById('btn-verify-groq');
    const btnGroqGenerate = document.getElementById('btn-groq-generate');
    const btnImportMrQuizzer = document.getElementById('btn-import-mrquizzer');
    const mrquizzerImportFile = document.getElementById('mrquizzer-import');

    let groqKeyValue = null;

    function getGroqKey() {
        return groqKeyValue || sessionStorage.getItem('mrquizzer_groq_api_key') || '';
    }

    function saveGroqKey(key) {
        groqKeyValue = key;
        const shouldSave = groqSaveSession?.checked === true;
        if (shouldSave) {
            sessionStorage.setItem('mrquizzer_groq_api_key', key);
        } else {
            sessionStorage.removeItem('mrquizzer_groq_api_key');
        }
        if (groqSaveSession) {
            localStorage.setItem('mrquizzer_groq_save_session', shouldSave ? 'true' : 'false');
        }
    }

    function setGroqStatus(message, className) {
        if (!groqStatus) return;
        groqStatus.textContent = message;
        groqStatus.className = 'status-msg ' + (className || '');
    }

    function updateGroqUsageBar(used, total) {
        if (!groqUsageBar || !groqUsageLabel) return;
        const percent = total > 0 ? Math.min(100, Math.round((used / total) * 100)) : 0;
        groqUsageBar.style.setProperty('--usage-width', percent + '%');
        groqUsageBar.style.background = '#e5e7eb';
        groqUsageBar.innerHTML = `<div class="usage-fill" style="width:${percent}%; background: linear-gradient(90deg, #0e56d0, #4f7fff); height:100%; border-radius:999px;"></div>`;
        groqUsageLabel.textContent = total > 0 ? `${percent}% of request limit used` : 'No usage data';
    }

    function openGroqConfig() {
        if (!groqModal) return;
        groqModal.classList.remove('hidden');
        loadGroqSettings();
    }

    function closeGroqConfig() {
        if (!groqModal) return;
        groqModal.classList.add('hidden');
    }

    function tryDecodeBase64(value) {
        if (typeof value !== 'string') return value;
        const cleaned = value.replace(/\s/g, '').replace(/^"+|"+$/g, '');
        if (cleaned.length < 4 || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) return value;
        try {
            const decodedBinary = atob(cleaned);
            const bytes = new Uint8Array(decodedBinary.length);
            for (let i = 0; i < decodedBinary.length; i++) bytes[i] = decodedBinary.charCodeAt(i);
            let decoded = '';
            try {
                decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            } catch (err) {
                decoded = new TextDecoder('iso-8859-1').decode(bytes);
            }
            if (/([\x00-\x08]|[\x0E-\x1F])/.test(decoded)) return value;
            try {
                return JSON.parse(decoded);
            } catch (err) {
                return decoded;
            }
        } catch (err) {
            return value;
        }
    }

    function normalizeQuestionValue(answer) {
        if (Array.isArray(answer)) return answer;
        if (typeof answer === 'number') return [answer];
        if (typeof answer !== 'string') return answer;
        const decoded = tryDecodeBase64(answer);
        if (Array.isArray(decoded)) return decoded;
        if (typeof decoded === 'string') {
            const trimmed = decoded.trim();
            if (/^\[.*\]$/.test(trimmed) || /^\{.*\}$/.test(trimmed)) {
                try {
                    return JSON.parse(trimmed);
                } catch (e) {
                    // fallback to string parsing
                }
            }
            return trimmed.split(',').map(part => {
                const num = Number(part.trim());
                return Number.isNaN(num) ? part.trim() : num;
            }).filter(v => v !== '');
        }
        return decoded;
    }

    function restoreSettingsFromMetadata(metadata) {
        if (!metadata) return;
        const fields = [
            ['set-language', 'language'],
            ['set-difficulty', 'difficulty'],
            ['set-questions', 'number_of_questions'],
            ['set-timer-mode', 'timer_mode'],
            ['set-countdown-limit', 'countdown_limit'],
            ['set-tricky', 'tricky_questions'],
            ['set-attach-docs', 'attach_additional_documents'],
            ['set-allow-own', 'allow_ai_own_content']
        ];
        fields.forEach(([id, key]) => {
            const el = document.getElementById(id);
            if (!el || typeof metadata[key] === 'undefined') return;
            if (el.tagName === 'SELECT') el.value = metadata[key];
            if (el.tagName === 'INPUT' && el.type === 'checkbox') el.checked = metadata[key] === true || metadata[key] === 'Yes';
        });
        if (Array.isArray(metadata.question_types)) {
            document.querySelectorAll('.checkbox-group input').forEach(cb => {
                cb.checked = metadata.question_types.includes(cb.value);
            });
        }
    }

    async function verifyGroqKey() {
        const apiKey = groqApiKeyInput?.value.trim() || getGroqKey();
        if (!apiKey) return setGroqStatus('Enter a valid Groq API key first.', 'status-error');
        setGroqStatus('Verifying Groq key...', '');
        try {
            const response = await fetch('https://api.groq.com/openai/v1/models', {
                headers: {
                    'Authorization': 'Bearer ' + apiKey,
                    'Content-Type': 'application/json'
                }
            });
            if (!response.ok) {
                const errText = await response.text();
                throw new Error(response.status + ' ' + errText);
            }
            const data = await response.json();
            const total = Number(response.headers.get('x-ratelimit-limit-requests') || 0);
            const remain = Number(response.headers.get('x-ratelimit-remaining-requests') || 0);
            const used = total > 0 ? total - remain : 0;
            const model = groqModelSelect?.value || 'unknown';
            updateGroqUsageBar(used, total);
            setGroqStatus(`Valid key. Model ${model} is available.`, 'status-success');
            saveGroqKey(apiKey);
            if (groqApiKeyInput) groqApiKeyInput.value = apiKey;
        } catch (e) {
            setGroqStatus('Verification failed: ' + e.message, 'status-error');
            updateGroqUsageBar(0, 0);
        }
    }

    function loadGroqSettings() {
        const savedModel = localStorage.getItem('mrquizzer_groq_model');
        const saveSession = localStorage.getItem('mrquizzer_groq_save_session') === 'true';
        if (groqModelSelect && savedModel) groqModelSelect.value = savedModel;
        if (groqSaveSession) groqSaveSession.checked = saveSession;
        const key = sessionStorage.getItem('mrquizzer_groq_api_key');
        if (key && groqApiKeyInput) groqApiKeyInput.value = key;
    }

    function buildGroqPrompt(text, settings) {
        return `Create a quiz using the following content and rules. Return ONLY valid JSON with a top-level object containing a single array "questions". Do not add any markdown, explanation, or extra text.

Content:
${text}

Rules:
1. Number of questions: ${settings.number_of_questions}
2. Difficulty: ${settings.difficulty}
3. Language: ${settings.language || 'en'}
4. Question types: ${settings.question_types.join(', ')}
5. Include explanations: ${settings.include_explanations ? 'Yes' : 'No'}
6. Tricky questions: ${settings.tricky_questions ? 'Yes' : 'No'}
7. Attach additional documents: ${settings.attach_additional_documents ? 'Yes' : 'No'}
8. Allow AI own content: ${settings.allow_ai_own_content ? 'Yes' : 'STRICTLY restrict to the provided text'}
9. Output format:
   - "questions" must be an array of objects.
   - Each object must include "question" and optionally "options".
   - "correct_answers" must be an array of numeric indexes when options are present, or plain text when not.
   - "explanation" must be plain text, not Base64 encoded.
   - Do not encode any field in Base64.

Example:
{
  "questions": [
    {
      "id": 1,
      "type": "mcq",
      "question": "Plain text question?",
      "options": ["A", "B", "C"],
      "correct_answers": [0],
      "explanation": "Plain text explanation here."
    }
  ]
}

Return valid JSON and nothing else.`;
    }

    async function generateWithGroq() {
        const text = sourceText.value.trim();
        if (!text) return alert('Enter text first.');
        const apiKey = groqApiKeyInput?.value.trim() || getGroqKey();
        if (!apiKey) return alert('Enter your Groq API key in the configuration popup.');
        const model = groqModelSelect?.value || 'openai/gpt-oss-120b';
        const finalPrompt = buildGroqPrompt(text, getSettings());
        setGroqStatus('Generating quiz with Groq...', '');
        try {
            const response = await fetch('https://api.groq.com/openai/v1/chat/completions', {
                method: 'POST',
                headers: {
                    'Content-Type': 'application/json',
                    'Authorization': 'Bearer ' + apiKey
                },
                body: JSON.stringify({
                    model,
                    messages: [
                        {
                            role: 'system',
                            content: 'You are a helpful assistant that generates quiz questions in JSON format. Return ONLY valid JSON, no markdown, no extra text.'
                        },
                        {
                            role: 'user',
                            content: finalPrompt
                        }
                    ],
                    max_completion_tokens: 2000,
                    temperature: 0.3,
                    top_p: 1,
                    service_tier: 'on_demand',
                    response_format: { type: 'json_object' }
                })
            });
            const data = await response.json();
            if (!response.ok || data.error) {
                throw new Error(data.error?.message || response.statusText || 'API response error');
            }
            saveGroqKey(apiKey);
            const content = data.choices && data.choices[0] && data.choices[0].message ? data.choices[0].message.content : '';
            if (!content) {
                throw new Error('No valid response content returned by Groq.');
            }
            jsonInput.value = content;
            jsonInput.dispatchEvent(new Event('input'));
            setGroqStatus('Groq returned a quiz successfully. Review the JSON below.', 'status-success');
            if (mrquizzerImportFile) mrquizzerImportFile.value = '';
        } catch (err) {
            setGroqStatus('Groq generation failed: ' + err.message, 'status-error');
        }
    }

    function importMrQuizzerFile(event) {
        const file = event.target.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
            try {
                const content = reader.result;
                const parsed = JSON.parse(content);
                if (!parsed || !Array.isArray(parsed.questions)) {
                    throw new Error('Invalid MrQuizzer file: missing questions array.');
                }
                if (parsed.source_context && sourceText) {
                    sourceText.value = parsed.source_context;
                }
                if (parsed.metadata) {
                    restoreSettingsFromMetadata(parsed.metadata);
                }
                const fullData = {
                    metadata: parsed.metadata || getSettings(),
                    questions: parsed.questions.map(q => ({
                        ...q,
                        correct_answers: normalizeQuestionValue(q.correct_answers),
                        explanation: tryDecodeBase64(q.explanation)
                    })),
                    source_context: parsed.source_context || sourceText.value || '',
                    last_prompt: parsed.last_prompt || ''
                };
                sessionStorage.setItem('mrquizzer_data', JSON.stringify(fullData));
                jsonInput.value = JSON.stringify({ questions: fullData.questions }, null, 2);
                jsonInput.dispatchEvent(new Event('input'));
                saveCache();
                alert('MrQuizzer file imported successfully.');
            } catch (error) {
                alert('Error importing MrQuizzer file: ' + error.message);
            } finally {
                if (mrquizzerImportFile) mrquizzerImportFile.value = '';
            }
        };
        reader.readAsText(file);
    }

    function saveCache() {
        localStorage.setItem('mrquizzer_cache', JSON.stringify({
            text: sourceText?.value || '',
            groq_model: groqModelSelect?.value || 'openai/gpt-oss-120b',
            groq_save_session: groqSaveSession?.checked ? 'true' : 'false'
        }));
    }

    function loadCachedSettings() {
        const cached = localStorage.getItem('mrquizzer_cache');
        if (cached) {
            try {
                const data = JSON.parse(cached);
                if (data.text && sourceText) sourceText.value = data.text;
                if (data.groq_model && groqModelSelect) groqModelSelect.value = data.groq_model;
                if (groqSaveSession) groqSaveSession.checked = data.groq_save_session === 'true';
            } catch (e) { }
        }
        loadGroqSettings();
    }

    if (btnVerifyGroq) btnVerifyGroq.addEventListener('click', verifyGroqKey);
    if (btnGroqGenerate) btnGroqGenerate.addEventListener('click', generateWithGroq);
    if (btnImportMrQuizzer) btnImportMrQuizzer.addEventListener('click', () => mrquizzerImportFile?.click());
    if (mrquizzerImportFile) mrquizzerImportFile.addEventListener('change', importMrQuizzerFile);

    window.addEventListener('beforeunload', () => {
        if (groqSaveSession && groqSaveSession.checked !== true) {
            sessionStorage.removeItem('mrquizzer_groq_api_key');
        }
    });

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

        const urls = {
            chatgpt: 'https://chatgpt.com/?q=',
            perplexity: 'https://www.perplexity.ai/?q=',
            duck: 'https://duck.ai/chat?ia=chat&origin=funnel_home_website&t=h_&kp=1&duckai=1&home=1&prompt=1&chip-select=chat&q='
        };

        const base = urls[selected_ai] || urls.chatgpt;
        const url = base + encodeURIComponent(finalPrompt);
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

    // Export functions to window so HTML onclick handlers can call them
    window.openGroqConfig = openGroqConfig;
    window.closeGroqConfig = closeGroqConfig;
});