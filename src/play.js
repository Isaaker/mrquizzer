document.addEventListener('DOMContentLoaded', () => {
    // 1. CARGA DE DATOS INICIAL
    const rawData = sessionStorage.getItem('mrquizzer_data');
    if (!rawData) { window.location.href = 'test_settings.html'; return; }

    let quizData = JSON.parse(rawData);
    const rawQuestions = quizData.questions || [];
    
    // Decoding helper for Hybrid System
    function decodeB64(str) {
        if (!str || typeof str !== 'string' || str.length < 2) return str;
        
        // Limpiar la cadena: quitar espacios que el AI a veces mete, y comillas
        const cleaned = str.replace(/\s/g, '').replace(/^"+|"+$/g, '');
        
        // Solo intentar si parece Base64 (mínimo 4 chars y caracteres válidos)
        if (cleaned.length < 4 || !/^[A-Za-z0-9+/=]+$/.test(cleaned)) return str;

        try {
            const binary = atob(cleaned);
            const bytes = new Uint8Array(binary.length);
            for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
            
            let decoded = "";
            try {
                // 1. Intentar UTF-8 (el estándar moderno)
                decoded = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
            } catch (e) {
                // 2. Fallback a ISO-8859-1 (Latin-1) si UTF-8 falla
                decoded = new TextDecoder('iso-8859-1').decode(bytes);
            }
            
            // Si el resultado tiene muchos caracteres de control, probablemente no era B64 válido para nosotros
            if (/[\x00-\x08\x0E-\x1F]/.test(decoded)) return str;

            try {
                return JSON.parse(decoded);
            } catch (e) {
                return decoded;
            }
        } catch (e) {
            return str;
        }
    }

    const questions = rawQuestions.map(q => ({
        ...q,
        correct_answers: decodeB64(q.correct_answers),
        // explanation might be base64 encoded
        explanation: decodeB64(q.explanation)
    }));
    
    let currentIndex = parseInt(localStorage.getItem('mq_current_idx')) || 0;
    let score = parseInt(localStorage.getItem('mq_score')) || 0;
    
    // Timer / Countdown State
    const settings = quizData.metadata || {};
    const timerMode = settings.timer_mode || 'stopwatch';
    const countdownLimit = settings.countdown_limit || 10; // in minutes
    
    let secondsElapsed = parseInt(localStorage.getItem('mq_timer')) || 0;
    let secondsRemaining = parseInt(localStorage.getItem('mq_timer_remaining'));
    if (isNaN(secondsRemaining)) secondsRemaining = (countdownLimit * 60);

    let userAnswers = JSON.parse(localStorage.getItem('mq_user_answers')) || []; 
    let isAnswered = false;
    let timerInterval;
    let distractionCount = parseInt(localStorage.getItem('mq_distractions')) || 0;

    const questionArea = document.getElementById('question-area');
    const explanationArea = document.getElementById('explanation-area');
    const btnNext = document.getElementById('btn-next');
    const progressBar = document.getElementById('progress-bar');
    const resultsScreen = document.getElementById('results-screen');
    const quizSetup = document.getElementById('quiz-setup');
    const timerDisplay = document.getElementById('timer-display');
    const reviewContainer = document.getElementById('review-container');

    // Modals
    const countdownModal = document.getElementById('countdown-modal');
    const distractionModal = document.getElementById('distraction-modal');
    const distractionMsg = document.getElementById('distraction-msg');
    const btnCountdownAccept = document.getElementById('btn-countdown-accept');
    const btnDistractionContinue = document.getElementById('btn-distraction-continue');

    // --- FUNCIONES CORE ---

    function renderMath() {
        if (window.MathJax && window.MathJax.typesetPromise) {
            window.MathJax.typesetPromise();
        }
    }

    function saveProgress() {
        localStorage.setItem('mq_current_idx', currentIndex);
        localStorage.setItem('mq_score', score);
        localStorage.setItem('mq_timer', secondsElapsed);
        localStorage.setItem('mq_timer_remaining', secondsRemaining);
        localStorage.setItem('mq_user_answers', JSON.stringify(userAnswers));
        localStorage.setItem('mq_distractions', distractionCount);
    }

    window.clearProgressAndReload = () => {
        Object.keys(localStorage).forEach(key => {
            if (key.startsWith('mq_')) {
                localStorage.removeItem(key);
            }
        });
        location.reload();
    };

    window.resetCurrentProgress = () => {
        if(confirm("Restart current progress?")) clearProgressAndReload();
    };

    function startTimer() {
        if (timerInterval) clearInterval(timerInterval);
        
        timerInterval = setInterval(() => {
            if (timerMode === 'countdown') {
                if (secondsRemaining > 0) {
                    secondsRemaining--;
                    updateTimerDisplay(secondsRemaining);
                    if (secondsRemaining < 60) {
                        if (timerDisplay) timerDisplay.style.color = '#dc3545';
                    }
                } else {
                    clearInterval(timerInterval);
                    showTimeUp();
                }
            } else {
                secondsElapsed++;
                updateTimerDisplay(secondsElapsed);
            }
            saveProgress();
        }, 1000);
    }

    function updateTimerDisplay(totalSecs) {
        if (!timerDisplay) return;
        const mins = Math.floor(totalSecs / 60);
        const secs = totalSecs % 60;
        timerDisplay.textContent = `${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
    }

    // Initial Display
    updateTimerDisplay(timerMode === 'countdown' ? secondsRemaining : secondsElapsed);

    function showTimeUp() {
        if (countdownModal) {
            countdownModal.style.display = 'flex';
        } else {
            alert("Time's up!");
            showResults();
        }
    }

    btnCountdownAccept?.addEventListener('click', () => {
        countdownModal.style.display = 'none';
        showResults();
    });

    // --- DISTRACTION MODE ---
    if (settings.distraction_mode) {
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) {
                if (!isAnswered && currentIndex < questions.length) {
                    distractionCount++;
                    saveProgress();
                }
            } else {
                // User returned
                if (!resultsScreen || resultsScreen.classList.contains('hidden') === false) return; // Already finished
                if (distractionModal && distractionCount > 0) {
                    distractionMsg.textContent = `During the test you already got distracted ${distractionCount} times.`;
                    distractionModal.style.display = 'flex';
                    if (timerInterval) clearInterval(timerInterval); // Pause timer
                }
            }
        });
    }

    btnDistractionContinue?.addEventListener('click', () => {
        distractionModal.style.display = 'none';
        startTimer(); // Resume timer
    });

    // --- LÓGICA DE PREGUNTAS ---

    function showQuestion(index) {
        if (index >= questions.length) { showResults(); return; }
        isAnswered = false;
        btnNext.style.display = 'none';
        explanationArea.style.display = 'none';
        
        const q = questions[index];
        progressBar.style.width = `${(index / questions.length) * 100}%`;

        let html = `
            <p class="badge">Question ${index + 1} of ${questions.length}</p>
            <h2 style="margin: 20px 0;">${q.question || q.text}</h2>
            <div id="options-container" class="options-list">
        `;

        if ((q.type === 'mcq' || q.type === 'true_false') && q.options) {
            q.options.forEach((opt, i) => {
                html += `<button class="option-btn j-choice" data-idx="${i}">${opt}</button>`;
            });
        } else {
            html += `
                <input type="text" id="j-input-text" class="input-select" style="width:100%; margin-bottom:10px;" placeholder="Type answer...">
                <button id="j-submit-text" class="btn-start" style="width:100%;">Submit</button>
            `;
        }

        html += `<button id="j-skip" class="btn-small" style="width:100%; margin-top:20px; border:1px dashed #ccc; background:none;">⏩ Skip Question</button></div>`;
        questionArea.innerHTML = html;
        
        renderMath();

        document.querySelectorAll('.j-choice').forEach(btn => {
            btn.addEventListener('click', () => handleMCQ(parseInt(btn.dataset.idx), btn));
        });

        if (document.getElementById('j-submit-text')) {
            document.getElementById('j-submit-text').addEventListener('click', handleText);
        }
        document.getElementById('j-skip').addEventListener('click', handleSkip);
    }

    function handleMCQ(selectedIndex, clickedBtn) {
        if (isAnswered) return;
        isAnswered = true;
        const q = questions[currentIndex];
        const correctOnes = Array.isArray(q.correct_answers) ? q.correct_answers.map(Number) : [Number(q.correct_answers)];
        const isCorrect = correctOnes.includes(Number(selectedIndex));

        document.querySelectorAll('.j-choice').forEach((btn, i) => {
            btn.disabled = true;
            if (correctOnes.includes(i)) btn.classList.add('correct');
            else if (i === selectedIndex) btn.classList.add('wrong');
        });

        userAnswers[currentIndex] = { type: 'mcq', choice: selectedIndex, correct: isCorrect };
        if (isCorrect) score++;
        finishStep(q);
    }

    function handleText() {
        if (isAnswered) return;
        const input = document.getElementById('j-input-text');
        const val = input.value.trim();
        if (!val) return;
        isAnswered = true;
        const q = questions[currentIndex];
        const normalizedInput = normalizeString(val);
        const correctAnswers = Array.isArray(q.correct_answers) ? q.correct_answers : [q.correct_answers];
        
        const isCorrect = correctAnswers.some(ans => normalizeString(ans.toString()) === normalizedInput);
        userAnswers[currentIndex] = { type: 'text', choice: val, correct: isCorrect };

        input.disabled = true;
        if (isCorrect) {
            score++;
            input.style.backgroundColor = "#d4edda";
            input.style.borderColor = "#28a745";
        } else {
            input.style.backgroundColor = "#f8d7da";
            input.style.borderColor = "#dc3545";
            const correctText = Array.isArray(q.correct_answers) ? q.correct_answers[0] : q.correct_answers;
            questionArea.insertAdjacentHTML('beforeend', `<p style="color:#dc3545; font-weight:bold; margin-top:10px;">Correct Answer: ${correctText}</p>`);
        }
        finishStep(q);
    }

    function normalizeString(str) {
        return str.toLowerCase()
            .normalize("NFD").replace(/[\u0300-\u036f]/g, "") // Remove accents
            .replace(/[.,\/#!$%\^&\*;:{}=\-_`~()]/g, "") // Remove punctuation
            .replace(/\s+/g, ' ') // Normalize spaces
            .trim();
    }

    function handleSkip() {
        if (isAnswered) return;
        isAnswered = true;
        userAnswers[currentIndex] = { type: 'skip', choice: null, correct: false };
        finishStep(questions[currentIndex]);
    }

    function finishStep(q) {
        document.getElementById('j-skip').style.display = 'none';
        if (document.getElementById('j-submit-text')) document.getElementById('j-submit-text').style.display = 'none';
        if (q.explanation) {
            explanationArea.textContent = q.explanation;
            explanationArea.style.display = 'block';
            renderMath();
        }
        btnNext.style.display = 'block';
        if (currentIndex === questions.length - 1) btnNext.textContent = "See Results";
        saveProgress();
    }

    btnNext.addEventListener('click', () => {
        currentIndex++;
        saveProgress();
        showQuestion(currentIndex);
    });

    // --- RESULTADOS Y REVISIÓN ---

    function showResults() {
        if (timerInterval) clearInterval(timerInterval);
        if(quizSetup) quizSetup.style.display = 'none';
        resultsScreen.classList.remove('hidden');
        const finalPercent = Math.round((score / questions.length) * 100);
        const scoreCircle = document.getElementById('score-display');
        scoreCircle.textContent = `${finalPercent}%`;
        
        if (finalPercent >= 80) scoreCircle.style.color = scoreCircle.style.borderColor = "#28a745";
        else if (finalPercent >= 50) scoreCircle.style.color = scoreCircle.style.borderColor = "#ffc107";
        else scoreCircle.style.color = scoreCircle.style.borderColor = "#dc3545";

        document.getElementById('result-text').textContent = `Score: ${score} out of ${questions.length}`;
        
        if (timerMode === 'countdown') {
            const totalSecs = (countdownLimit * 60) - secondsRemaining;
            const mins = Math.floor(totalSecs / 60);
            const secs = totalSecs % 60;
            document.getElementById('time-result').textContent = `Total Time Used: ${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        } else {
            const mins = Math.floor(secondsElapsed / 60);
            const secs = secondsElapsed % 60;
            document.getElementById('time-result').textContent = `Total Time: ${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
        }

        if (distractionCount > 0) {
            document.getElementById('time-result').insertAdjacentHTML('beforeend', `<br><span style="color:#666; font-size:0.8rem;">Distractions detected: ${distractionCount} 🚫</span>`);
        }

        if (finalPercent === 100 && typeof confetti === 'function') confetti({ particleCount: 150, spread: 70, origin: { y: 0.6 } });
        buildReview();
    }

    function buildReview() {
        reviewContainer.innerHTML = '';
        questions.forEach((q, i) => {
            const ans = userAnswers[i] || { type: 'skip', choice: null, correct: false };
            let userText = "Skipped", correctText = "";

            if (q.options) {
                const cIndices = Array.isArray(q.correct_answers) ? q.correct_answers.map(Number) : [Number(q.correct_answers)];
                correctText = cIndices.map(idx => q.options[idx] || "N/A").join(', ');
                if (ans.type !== 'skip' && ans.choice !== null) userText = q.options[ans.choice] || "Unknown";
            } else {
                correctText = Array.isArray(q.correct_answers) ? q.correct_answers.join(' / ') : q.correct_answers;
                if (ans.type !== 'skip') userText = ans.choice;
            }

            const item = document.createElement('div');
            item.className = `review-item ${ans.correct ? 'is-correct' : (ans.type === 'skip' ? '' : 'is-wrong')}`;
            item.innerHTML = `
                <span class="review-q">${i + 1}. ${q.question || q.text}</span>
                <div class="review-ans">Your Answer: <span class="${ans.correct ? 'text-success' : 'text-danger'}">${userText}</span></div>
                <div class="review-ans">Correct: <span class="text-success">${correctText}</span></div>
                ${q.explanation ? `<div class="review-ans" style="margin-top:8px; padding:8px; background:#f0f7ff; border-radius:6px; font-size:0.85rem;"><strong>Note:</strong> ${q.explanation}</div>` : ''}
                <button onclick="deepExplain(${i})" class="ai-btn" style="margin-top:10px; padding: 4px 8px; font-size:0.7rem;">🤖 Ask AI for more detail</button>
            `;
            reviewContainer.appendChild(item);
        });
        renderMath();
    }

    // --- FUNCIONES GLOBALES (ACCESIBLES DESDE EL HTML) ---

    window.toggleReview = () => reviewContainer.classList.toggle('hidden');
    
    window.deepExplain = (idx) => {
        const q = questions[idx];
        const correct = q.options ? (Array.isArray(q.correct_answers) ? q.correct_answers.map(i => q.options[i]).join(', ') : q.options[q.correct_answers]) : q.correct_answers;
        const prompt = `Explain this question:\n\nQuestion: "${q.question || q.text}"\nCorrect Answer: "${correct}"\n\nPlease provide a detailed explanation.`;
        navigator.clipboard.writeText(prompt);
        alert("Prompt copied!");
    };

    window.shareResults = (platform) => {
        const scoreText = document.getElementById('score-display').textContent;
        const text = `I just scored ${scoreText} on MrQuizzer! 🚀 The best way to learn with AI. 🧠\nTry it yourself: https://mrquizzer.piscinadeentropia.es`;
        const urls = {
            whatsapp: `https://wa.me/?text=${encodeURIComponent(text)}`,
            twitter: `https://twitter.com/intent/tweet?text=${encodeURIComponent(text)}`,
            linkedin: `https://www.linkedin.com/sharing/share-offsite/?url=${encodeURIComponent('https://mrquizzer.piscinadeentropia.es')}&summary=${encodeURIComponent(text)}`,
            facebook: `https://www.facebook.com/sharer/sharer.php?u=${encodeURIComponent('https://mrquizzer.piscinadeentropia.es')}&quote=${encodeURIComponent(text)}`
        };
        window.open(urls[platform], '_blank');
    };

    window.downloadResults = () => {
        let content = `MrQuizzer Results\n================\n\n`;
        content += `Score: ${score} / ${questions.length} (${Math.round((score/questions.length)*100)}%)\n`;
        content += `Time: ${document.getElementById('time-result').innerText.split('\n')[0]}\n`;
        if (distractionCount > 0) content += `Distractions: ${distractionCount}\n`;
        content += `\nReview:\n-------\n\n`;

        questions.forEach((q, i) => {
            const ans = userAnswers[i] || { type: 'skip', choice: null, correct: false };
            content += `${i + 1}. ${q.question || q.text}\n`;
            content += `   Your Answer: ${ans.choice || (ans.type === 'skip' ? 'Skipped' : 'N/A')}\n`;
            content += `   Correct: ${Array.isArray(q.correct_answers) ? q.correct_answers.join(' / ') : q.correct_answers}\n`;
            if (q.explanation) content += `   Explanation: ${q.explanation}\n`;
            content += `\n`;
        });

        const blob = new Blob([content], { type: 'text/plain' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mrquizzer_results_${new Date().toISOString().slice(0,10)}.txt`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    window.copyToClipboard = () => {
        const scoreText = document.getElementById('score-display').textContent;
        navigator.clipboard.writeText(`MrQuizzer Score: ${scoreText} 🧠`);
        alert("Score copied!");
    };

    window.copyQuizJson = () => {
        const data = sessionStorage.getItem('mrquizzer_data');
        if (data) {
            navigator.clipboard.writeText(data);
            alert("Quiz JSON copied to clipboard!");
        }
    };

    window.downloadMrQuizzer = () => {
        const data = sessionStorage.getItem('mrquizzer_data');
        if (!data) return alert('No quiz data available for export.');
        const blob = new Blob([data], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `mrquizzer_test_${new Date().toISOString().slice(0,10)}.mrquizzer`;
        document.body.appendChild(a);
        a.click();
        document.body.removeChild(a);
        URL.revokeObjectURL(url);
    };

    window.copyTestLink = () => {
        const encodedData = btoa(unescape(encodeURIComponent(sessionStorage.getItem('mrquizzer_data'))));
        navigator.clipboard.writeText(`https://mrquizzer.piscinadeentropia.es/share.html?test=${encodedData}`);
        alert("Test link copied!");
    };

    window.toggleRegenerate = () => document.getElementById('regenerate-container').classList.toggle('hidden');

    window.copyRegeneratePrompt = () => {
        const oldQs = questions.map(q => q.question || q.text);
        const lastPrompt = quizData.last_prompt || localStorage.getItem('mrquizzer_last_prompt');
        const s = quizData.metadata || {};
        const source = quizData.source_context || localStorage.getItem('mrquizzer_source_context') || "previous content";

        let prompt = "";
        if (lastPrompt) {
            prompt = `I want to continue the previous quiz but with NEW questions.
Here is the ORIGINAL PROMPT I used for the context and rules:
----------------
${lastPrompt}
----------------

STRICT INSTRUCTIONS FOR THIS NEW REQUEST:
1. Generate ${s.number_of_questions || 10} NEW questions.
2. DO NOT repeat any of these questions from the previous set:
${JSON.stringify(oldQs, null, 2)}
3. Maintain the SAME difficulty and formatting rules (Base64 for correct_answers AND explanation).
4. Return ONLY the JSON object.
`.trim();
        } else {
            // Reconstructed fallback
            prompt = `
Create NEW questions based on this content: "${source}"
RULES:
1. Language: ${s.language || 'en'}
2. Difficulty: ${s.difficulty || 'medium'}
3. Types: ${(s.question_types || ['mcq']).join(', ')}
4. Include Explanations: ${s.include_explanations ? 'Yes' : 'No'}
5. Tricky Questions: ${s.tricky_questions ? 'Yes' : 'No'}
6. Allow AI's own knowledge: ${s.allow_ai_own_content ? 'Yes' : 'STRICTLY restrict to the provided text'}
7. Format: JSON with "questions" array. Base64 for "correct_answers" AND "explanation".
4. DO NOT REPEAT: ${JSON.stringify(oldQs, null, 2)}
`.trim();
        }

        navigator.clipboard.writeText(prompt);
        alert("Full context prompt copied!");
        return prompt;
    };

    window.regeneratePrompt = (ai) => {
        const prompt = window.copyRegeneratePrompt();
        const encodedPrompt = encodeURIComponent(prompt);
        
        const baseUrl = ai === 'chatgpt' ? "https://chatgpt.com/" : "https://www.perplexity.ai/";
        const fullUrl = ai === 'chatgpt' ? `https://chatgpt.com/?q=${encodedPrompt}` : `https://chatgpt.com/?q=${encodedPrompt}`;

        if (encodedPrompt.length > 1800) {
            alert("Source text is too large for the link. Prompt has been copied, just paste it (Ctrl+V) in the AI chat.");
            window.open(baseUrl, '_blank');
        } else {
            window.open(fullUrl, '_blank');
        }
    };

    document.getElementById('btn-load-new')?.addEventListener('click', () => {
        const val = document.getElementById('json-input-new').value.trim();
        if (!val) return;
        
        try {
            let cleanVal = val;
            if (!val.startsWith('{')) {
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
                    const jsonMatch = val.match(/\{[\s\S]*\}/);
                    if (jsonMatch) cleanVal = jsonMatch[0];
                }
            }

            const newData = JSON.parse(cleanVal);
            if (newData.questions && Array.isArray(newData.questions)) {
                // Preservar contexto anterior si el nuevo JSON no lo trae
                const fullData = {
                    metadata: newData.metadata || quizData.metadata || {},
                    questions: newData.questions,
                    source_context: newData.source_context || quizData.source_context || "",
                    last_prompt: newData.last_prompt || quizData.last_prompt || ""
                };
                sessionStorage.setItem('mrquizzer_data', JSON.stringify(fullData));
                window.clearProgressAndReload();
            } else {
                alert("Invalid JSON: Missing 'questions' array.");
            }
        } catch (e) { 
            alert("Invalid Quiz Data: " + e.message); 
        }
    });

    startTimer();
    showQuestion(currentIndex);
});