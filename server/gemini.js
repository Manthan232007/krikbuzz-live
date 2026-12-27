// One call to Gemini that must return JSON. Throws on any failure.
module.exports = async function gemini(rules, text, fetcher = fetch) {
  const model = process.env.GEMINI_MODEL || 'gemini-3.5-flash-lite';
  const res = await fetcher(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
    method:'POST', signal:AbortSignal.timeout(8000),
    headers:{'Content-Type':'application/json', 'x-goog-api-key':process.env.GEMINI_API_KEY},
    body:JSON.stringify({systemInstruction:{parts:[{text:rules}]}, contents:[{role:'user', parts:[{text}]}],
      generationConfig:{responseMimeType:'application/json'}})});
  if (!res.ok) throw new Error('Gemini HTTP ' + res.status);
  const data = await res.json();
  return JSON.parse(data.candidates[0].content.parts.map(p => p.text || '').join(''));
};
