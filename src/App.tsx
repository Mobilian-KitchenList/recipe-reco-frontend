import { useMemo, useState } from "react";
import CommunityPanel from "./CommunityPanel";

type RecipeResult = {
  dishName: string;
  difficulty: string;
  time: string;
  ingredients: string[];
  steps: string[];
  tips: string[];
  rawText: string;
};

const LLM_API_BASE =
  (import.meta.env.VITE_LLM_API_BASE as string | undefined) || "/ollama-llm-api";

const RECIPE_API_BASE =
  (import.meta.env.VITE_RECIPE_API_BASE as string | undefined) || "";

type HybridRecoResponse = {
  user_id: string;
  query: string | null;
  embedding_model: string | null;
  used_recipe_vector: boolean;
  used_ingredient_vector: boolean;
  priority_pantry: Array<{
    name: string;
    signal: string;
    quantity?: number | null;
    unit?: string | null;
    expiry_date?: string | null;
    vector_score?: number | null;
  }>;
  vector_recipes: Array<{
    recipe_id: string;
    title: string;
    vector_score?: number | null;
    ingredient_preview: string[];
  }>;
  keyword_fallback_recipes: Array<{
    recipe_id: string;
    title: string;
    ingredient_preview: string[];
  }>;
  suggested_ingredients: Array<Record<string, unknown>>;
  meal_ideas: string[];
  recommended_recipes: Array<{
    title: string;
    reason: string;
    uses_priority_pantry: boolean;
  }>;
  retrieval_notes: string;
};

const DEFAULT_PROMPT = `너는 한국 가정식 요리 코치야.
아래 재료를 바탕으로 1인분 기준 레시피를 제안해줘.

[언어·문자 규칙 — 반드시 지킬 것]
- 본문은 모두 한국어(한글)로만 작성한다.
- 영어 단어를 쓰지 않는다. (예: aside, cook → "따로 두다", "익히다" 등 한글로)
- 일본어·중국어·번체 한자 문장을 섞지 않는다. (예: 調整, 熟, 中 불사용)
- 불·온도는 "약불/중불/센불", "중간 불 세기"처럼 한글로만 표현한다.
- 이상한 기호나 깨진 문자를 넣지 않는다.

응답 형식은 반드시 다음 섹션 순서를 지켜 (마크다운 굵게/별표 없이 평문으로):
요리명:
난이도:
조리시간:
재료:
- ...
조리순서:
1. ...
꿀팁:
- ... (여러 줄이면 각 줄을 - 로)`;

/** LLM이 마크다운(**굵게**, * 불릿, `1.  ` 단계)으로 줄 때도 파싱되게 정규화 */
function stripLine(line: string): string {
  return line
    .replace(/\*\*/g, "")
    .replace(/^#{1,6}\s+/, "")
    .trim();
}

function valueAfterLabel(line: string, label: string): string {
  const re = new RegExp(
    `^${label}\\s*[:：]\\s*(.*)$`
  );
  const m = stripLine(line).match(re);
  return m ? m[1].trim() : "";
}

/** LLM이 섞는 일본어 가나·흔한 영어·끼어든 한자 뭉치 등 표시용 정리 */
function polishRecipeLine(s: string): string {
  const hasHangul = /[가-힣]/.test(s);
  return s
    .replace(/\baside\b/gi, "따로")
    .replace(/\bcook\b/gi, "조리")
    .replace(/[\u3040-\u309f\u30a0-\u30ff]+/g, "")
    .replace(/[\u4e00-\u9fff]+/g, () => (hasHangul ? " " : ""))
    .replace(/\s{2,}/g, " ")
    .replace(/\s+([,.!?])/g, "$1")
    .trim();
}

function parseRecipeText(text: string): RecipeResult {
  const lines = text.split(/\r?\n/).map(stripLine);

  const dishLine = lines.find((l) => /^요리명\s*[:：]/.test(l));
  const dishName =
    (dishLine && valueAfterLabel(dishLine, "요리명")) || "추천 레시피";

  const diffLine = lines.find((l) => /^난이도\s*[:：]/.test(l));
  const difficulty =
    (diffLine && valueAfterLabel(diffLine, "난이도")) || "-";

  const timeLine = lines.find((l) => /^조리시간\s*[:：]/.test(l));
  const time = (timeLine && valueAfterLabel(timeLine, "조리시간")) || "-";

  const ingredientStart = lines.findIndex((l) => /^재료\s*[:：]?/.test(l));
  const stepStart = lines.findIndex((l) => /^조리\s*순서\s*[:：]?/.test(l));
  const tipStart = lines.findIndex((l) => /^꿀팁\s*[:：]?/.test(l));

  const ingEnd =
    stepStart > ingredientStart
      ? stepStart
      : tipStart > ingredientStart
        ? tipStart
        : lines.length;

  const ingredients: string[] = [];
  if (ingredientStart >= 0) {
    for (let i = ingredientStart + 1; i < ingEnd; i++) {
      const line = lines[i];
      if (!line) continue;
      const bullet = line.match(/^\s*[-*]\s+(.+)$/);
      if (bullet) {
        ingredients.push(bullet[1].trim());
      }
    }
    const sameLine = valueAfterLabel(lines[ingredientStart], "재료");
    if (sameLine && ingredients.length === 0) {
      ingredients.push(sameLine);
    }
  }

  const stepEnd = tipStart > stepStart ? tipStart : lines.length;
  const steps: string[] = [];
  if (stepStart >= 0) {
    for (let i = stepStart + 1; i < stepEnd; i++) {
      const line = lines[i];
      if (!line) continue;
      const num = line.match(/^\d+\.\s*(.+)$/);
      if (num) {
        steps.push(num[1].trim());
      }
    }
  }

  const tips: string[] = [];
  if (tipStart >= 0) {
    const onHeader = valueAfterLabel(lines[tipStart], "꿀팁");
    let bulletCount = 0;
    for (let i = tipStart + 1; i < lines.length; i++) {
      const line = lines[i];
      if (!line) continue;
      const b = line.match(/^\s*[*•-]\s+(.+)$/);
      if (b) {
        tips.push(b[1].trim());
        bulletCount += 1;
      }
    }
    if (bulletCount === 0) {
      if (onHeader) {
        tips.push(onHeader);
      } else {
        const rest = lines.slice(tipStart + 1).filter(Boolean).join(" ").trim();
        if (rest) tips.push(rest);
      }
    }
  }

  return {
    dishName: polishRecipeLine(dishName) || "추천 레시피",
    difficulty: polishRecipeLine(difficulty) || "-",
    time: polishRecipeLine(time) || "-",
    ingredients: ingredients.map((x) => polishRecipeLine(x)).filter(Boolean),
    steps: steps.map((x) => polishRecipeLine(x)).filter(Boolean),
    tips: tips.map((x) => polishRecipeLine(x)).filter(Boolean),
    rawText: text
  };
}

export default function App() {
  const [mode, setMode] = useState<"ollama" | "hybrid" | "community">("hybrid");
  const [ingredients, setIngredients] = useState("양파, 달걀, 대파, 간장, 밥");
  const [extraRequest, setExtraRequest] = useState("매운맛은 약하게, 15분 내 조리");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [answer, setAnswer] = useState<string>("");
  const [lastRequestedAt, setLastRequestedAt] = useState<string>("");
  const model = "llama3.1";

  const [userId, setUserId] = useState("");
  const [ragQuery, setRagQuery] = useState("유통기한 임박·남은 재료 위주로 저녁 메뉴 추천");
  const [hybridLoading, setHybridLoading] = useState(false);
  const [hybridError, setHybridError] = useState<string | null>(null);
  const [hybridResult, setHybridResult] = useState<HybridRecoResponse | null>(null);
  const [hybridRequestedAt, setHybridRequestedAt] = useState<string>("");

  const parsed = useMemo(() => parseRecipeText(answer), [answer]);

  const onHybridSubmit = async () => {
    if (!userId.trim()) {
      setHybridError("회원 ID(userId)를 입력해 주세요. (Mongo 식재료 문서와 동일)");
      return;
    }
    setHybridLoading(true);
    setHybridError(null);
    setHybridResult(null);
    setHybridRequestedAt(new Date().toLocaleTimeString("ko-KR"));
    try {
      const res = await fetch(
        `${RECIPE_API_BASE}/api/v1/recipes/rag/hybrid-recommend`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            user_id: userId.trim(),
            query: ragQuery.trim() || null,
            max_vector_recipes: 12,
            max_priority_pantry: 24
          })
        }
      );
      if (!res.ok) {
        const text = await res.text();
        throw new Error(`API ${res.status}: ${text}`);
      }
      const data = (await res.json()) as HybridRecoResponse;
      setHybridResult(data);
    } catch (err) {
      const message = err instanceof Error ? err.message : "알 수 없는 오류";
      setHybridError(message);
    } finally {
      setHybridLoading(false);
    }
  };

  const onSubmit = async () => {
    if (!ingredients.trim()) {
      setError("재료를 1개 이상 입력해 주세요.");
      return;
    }

    setLoading(true);
    setError(null);
    setAnswer("");
    setLastRequestedAt(new Date().toLocaleTimeString("ko-KR"));

    const userPrompt = `${DEFAULT_PROMPT}

[보유 재료]
${ingredients}

[추가 요청]
${extraRequest || "없음"}`;

    try {
      const res = await fetch(`${LLM_API_BASE}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model,
          prompt: userPrompt,
          stream: false,
          options: {
            temperature: 0.35,
            top_p: 0.9
          }
        })
      });

      if (!res.ok) {
        const text = await res.text();
        throw new Error(`LLM 요청 실패 (${res.status}): ${text}`);
      }

      const data = (await res.json()) as { response?: string };
      setAnswer(data.response || "응답이 비어 있습니다.");
    } catch (err) {
      const message = err instanceof Error ? err.message : "알 수 없는 오류";
      setError(message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="app">
      <header className="top">
        <div className="brandRow">
          <div className="brand">KitchenList AI</div>
          <span className="statusChip">LLM 연결</span>
        </div>
        <h1>오늘의 추천 레시피</h1>
        <p>보유 재료를 기반으로 개인 맞춤 요리 아이디어를 추천합니다.</p>
        <div className="modeTabs" role="tablist">
          <button
            type="button"
            className={mode === "hybrid" ? "active" : ""}
            onClick={() => setMode("hybrid")}
          >
            하이브리드 RAG
          </button>
          <button
            type="button"
            className={mode === "ollama" ? "active" : ""}
            onClick={() => setMode("ollama")}
          >
            로컬 LLM
          </button>
          <button
            type="button"
            className={mode === "community" ? "active" : ""}
            onClick={() => setMode("community")}
          >
            레시피 광장
          </button>
        </div>
      </header>

      <main className="content">
        {mode === "community" && <CommunityPanel apiBase={RECIPE_API_BASE} userId={userId} setUserId={setUserId} />}
        {mode === "hybrid" && (
          <>
            <section className="card">
              <div className="miniInfo">
                <span>Atlas 벡터 + 우선 식재료 + LLM</span>
                <span>요청: {hybridRequestedAt || "-"}</span>
              </div>
              <p className="hybridHint">
                recipe-service의 Mongo Atlas 벡터 인덱스와 식재료 필터(유통기한
                임박·다량 보유)를 합친 추천입니다. 로컬 개발 시 Vite가{" "}
                <code>/api</code>를 8002(도커 recipe)로 넘깁니다.
              </p>
              <label>회원 ID (Mongo userId)</label>
              <input
                className="textIn"
                value={userId}
                onChange={(e) => setUserId(e.target.value)}
                placeholder="예: 507f1f77bcf86cd799439011"
              />
              <label>요청 문장</label>
              <textarea
                value={ragQuery}
                onChange={(e) => setRagQuery(e.target.value)}
                placeholder="취향·상황"
              />
              <button type="button" disabled={hybridLoading} onClick={onHybridSubmit}>
                {hybridLoading ? "추천 중..." : "하이브리드 추천 받기"}
              </button>
              {hybridError && <p className="error">{hybridError}</p>}
            </section>

            {hybridResult && (
              <section className="card result hybridResult">
                <div className="chips">
                  <span>
                    레시피 벡터:{" "}
                    {hybridResult.used_recipe_vector ? "사용" : "폴백/미사용"}
                  </span>
                  <span>
                    식재료 벡터:{" "}
                    {hybridResult.used_ingredient_vector ? "사용" : "폴백/미사용"}
                  </span>
                  {hybridResult.embedding_model && (
                    <span>임베딩: {hybridResult.embedding_model}</span>
                  )}
                </div>
                <p className="retrievalNotes">{hybridResult.retrieval_notes}</p>

                <h3>우선 소비 식재료</h3>
                <ul className="compactList">
                  {hybridResult.priority_pantry.length === 0 ? (
                    <li className="mutedTip">조건에 맞는 항목 없음</li>
                  ) : (
                    hybridResult.priority_pantry.map((p) => (
                      <li key={`${p.name}-${p.signal}`}>
                        <strong>{p.name}</strong>{" "}
                        <span className="signalTag">{p.signal}</span>
                        {p.quantity != null && (
                          <span className="mutedTip">
                            {" "}
                            {p.quantity}
                            {p.unit || ""}
                          </span>
                        )}
                        {p.expiry_date && (
                          <span className="mutedTip"> 유통 {p.expiry_date}</span>
                        )}
                      </li>
                    ))
                  )}
                </ul>

                <h3>벡터 검색 레시피</h3>
                <ul className="compactList">
                  {hybridResult.vector_recipes.length === 0 ? (
                    <li className="mutedTip">없음 (키워드 폴백 참고)</li>
                  ) : (
                    hybridResult.vector_recipes.map((r) => (
                      <li key={r.recipe_id}>
                        {r.title}
                        {r.vector_score != null && (
                          <span className="mutedTip"> · {r.vector_score.toFixed(4)}</span>
                        )}
                      </li>
                    ))
                  )}
                </ul>

                <h3>키워드 폴백 레시피</h3>
                <ul className="compactList">
                  {hybridResult.keyword_fallback_recipes.length === 0 ? (
                    <li className="mutedTip">없음</li>
                  ) : (
                    hybridResult.keyword_fallback_recipes.map((r) => (
                      <li key={r.recipe_id}>{r.title}</li>
                    ))
                  )}
                </ul>

                <h3>추천 메뉴 (LLM)</h3>
                <ul className="compactList">
                  {hybridResult.recommended_recipes.map((r, i) => (
                    <li key={`${r.title}-${i}`}>
                      <strong>{r.title}</strong> — {r.reason}
                    </li>
                  ))}
                </ul>

                <h3>메뉴 아이디어</h3>
                <ul className="compactList">
                  {hybridResult.meal_ideas.map((m, i) => (
                    <li key={`${i}-${m.slice(0, 12)}`}>{m}</li>
                  ))}
                </ul>

                <h3>보완 재료 제안</h3>
                <ul className="compactList">
                  {hybridResult.suggested_ingredients.map((s, i) => (
                    <li key={i}>
                      {String(s.name ?? "")}{" "}
                      <span className="mutedTip">{String(s.reason ?? "")}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}

        {mode === "ollama" && (
        <section className="card">
          <div className="miniInfo">
            <span>모델: {model}</span>
            <span>마지막 요청: {lastRequestedAt || "-"}</span>
          </div>

          <label>보유 재료 (쉼표로 구분)</label>
          <textarea
            value={ingredients}
            onChange={(e) => setIngredients(e.target.value)}
            placeholder="예: 감자, 양파, 돼지고기, 고추장"
          />

          <label>추가 요청</label>
          <textarea
            value={extraRequest}
            onChange={(e) => setExtraRequest(e.target.value)}
            placeholder="예: 다이어트식, 국물 적게"
          />

          <button disabled={loading} onClick={onSubmit}>
            {loading ? "추천 생성 중..." : "레시피 추천 받기"}
          </button>

          {error && <p className="error">{error}</p>}
        </section>
        )}

        {mode === "ollama" && answer && (
          <section className="card result">
            <h2>{parsed.dishName}</h2>
            <div className="chips">
              <span>난이도: {parsed.difficulty}</span>
              <span>조리시간: {parsed.time}</span>
            </div>

            <h3>재료</h3>
            <ul>
              {(parsed.ingredients.length ? parsed.ingredients : ["분석된 재료 없음"]).map(
                (item, idx) => (
                  <li key={`${item}-${idx}`}>{item}</li>
                )
              )}
            </ul>

            <h3>조리 순서</h3>
            <ol>
              {(parsed.steps.length ? parsed.steps : ["조리 단계 파싱 실패, 원문 확인"]).map(
                (step, idx) => (
                  <li key={`${step}-${idx}`}>{step.replace(/^\d+\.\s*/, "")}</li>
                )
              )}
            </ol>

            <h3>꿀팁</h3>
            {parsed.tips.length > 0 ? (
              <ul className="tipList">
                {parsed.tips.map((t, idx) => (
                  <li key={`${idx}-${t.slice(0, 20)}`}>{t}</li>
                ))}
              </ul>
            ) : (
              <p className="mutedTip">꿀팁 없음</p>
            )}

            <details>
              <summary>원문 응답 보기</summary>
              <pre>{parsed.rawText}</pre>
            </details>
          </section>
        )}
      </main>
      <footer className="bottomNav">
        <a href="/home/">홈</a>
        <a href="/receipt/">영수증</a>
        <a href={import.meta.env.BASE_URL} className="active">
          레시피
        </a>
      </footer>
    </div>
  );
}
