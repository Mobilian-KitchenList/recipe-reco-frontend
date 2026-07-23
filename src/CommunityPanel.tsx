import { useEffect, useState } from "react";
import "./CommunityPanel.css";

type Props = {
  apiBase: string;
  userId: string;
  setUserId: (value: string) => void;
};

type Recipe = {
  id: string;
  title: string;
  description?: string;
  image_url?: string;
  cooking_time?: string;
  difficulty?: string;
  like_count?: number;
  comment_count?: number;
  interest_count?: number;
  viewer_liked?: boolean;
  viewer_interested?: boolean;
  cuisine?: string;
  tags?: string[];
  source_type?: string;
  source?: { provider?: string; dataset?: string };
  ingredients?: RecipeIngredient[];
  steps?: RecipeStep[];
  nutrition?: Nutrition;
};

type RecipeIngredient = {
  name: string;
  amount?: string;
  quantity?: number;
  unit?: string;
  note?: string;
  optional?: boolean;
};

type RecipeStep = {
  step_number: number;
  instruction: string;
  images?: string[];
};

type Nutrition = {
  serving_weight?: string | number;
  calories_kcal?: string | number;
  carbohydrate_g?: string | number;
  protein_g?: string | number;
  fat_g?: string | number;
  sodium_mg?: string | number;
};

type RecipeComment = {
  id: string;
  nickname?: string;
  user_id: string;
  content: string;
  created_at: string;
};

type Availability = {
  name: string;
  required_quantity?: number;
  required_unit?: string;
  available_quantity?: number;
  shortage_quantity?: number;
  status: "enough" | "insufficient" | "missing" | "unit_mismatch" | "unknown_requirement" | "optional_missing";
};

type ReadinessDetail = {
  recipe: Recipe;
  readiness: {
    can_cook: boolean;
    enough_count: number;
    shortage_count: number;
    ingredients: Availability[];
  };
};

type IngredientDraft = { name: string; quantity: string; unit: string; optional: boolean };
type StepDraft = { instruction: string; image: string };
type NutritionDraft = Record<keyof Nutrition, string>;

const EMPTY_NUTRITION: NutritionDraft = {
  serving_weight: "",
  calories_kcal: "",
  carbohydrate_g: "",
  protein_g: "",
  fat_g: "",
  sodium_mg: ""
};

const NUTRITION_LABELS: Array<[keyof Nutrition, string, string]> = [
  ["serving_weight", "1인분 중량", "g"],
  ["calories_kcal", "열량", "kcal"],
  ["carbohydrate_g", "탄수화물", "g"],
  ["protein_g", "단백질", "g"],
  ["fat_g", "지방", "g"],
  ["sodium_mg", "나트륨", "mg"]
];

const UNIT_OPTIONS = [
  ["g", "그램"], ["kg", "킬로그램"], ["ml", "밀리리터"], ["l", "리터"],
  ["tsp", "작은술"], ["tbsp", "큰술"], ["cup", "컵"], ["piece", "개"],
  ["clove", "쪽"], ["bunch", "단"], ["pack", "팩"], ["pinch", "약간"],
  ["serving", "인분"], ["bowl", "공기"], ["slice", "장"], ["can", "캔"]
];

const statusLabel: Record<Availability["status"], string> = {
  enough: "보유 충분",
  insufficient: "수량 부족",
  missing: "재료 없음",
  unit_mismatch: "단위 확인 필요",
  unknown_requirement: "필요량 미등록",
  optional_missing: "선택 재료 없음"
};

export default function CommunityPanel({ apiBase, userId, setUserId }: Props) {
  const [tab, setTab] = useState<"browse" | "interests" | "upload">("browse");
  const [recipes, setRecipes] = useState<Recipe[]>([]);
  const [interests, setInterests] = useState<Recipe[]>([]);
  const [selectedRecipe, setSelectedRecipe] = useState<Recipe | null>(null);
  const [detailComments, setDetailComments] = useState<RecipeComment[]>([]);
  const [readiness, setReadiness] = useState<ReadinessDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [message, setMessage] = useState("");
  const [commentRecipeId, setCommentRecipeId] = useState<string | null>(null);
  const [comment, setComment] = useState("");

  const [title, setTitle] = useState("");
  const [description, setDescription] = useState("");
  const [cover, setCover] = useState("");
  const [minutes, setMinutes] = useState("30");
  const [servings, setServings] = useState("2");
  const [ingredients, setIngredients] = useState<IngredientDraft[]>([
    { name: "", quantity: "", unit: "g", optional: false }
  ]);
  const [steps, setSteps] = useState<StepDraft[]>([{ instruction: "", image: "" }]);
  const [nutrition, setNutrition] = useState<NutritionDraft>({ ...EMPTY_NUTRITION });

  const authHeaders = (): Record<string, string> => ({
    "Content-Type": "application/json",
    "X-User-Id": userId.trim(),
    "X-User-Nickname": encodeURIComponent("KitchenList 회원")
  });

  const requireUser = () => {
    if (!userId.trim()) {
      setMessage("회원 ID를 먼저 입력해 주세요.");
      return false;
    }
    return true;
  };

  const loadRecipes = async () => {
    const headers = userId.trim() ? { "X-User-Id": userId.trim() } : undefined;
    const res = await fetch(`${apiBase}/api/v1/recipes?size=30`, { headers });
    if (!res.ok) throw new Error(`레시피 조회 실패 (${res.status})`);
    const data = await res.json() as { items: Recipe[] };
    setRecipes(data.items);
  };

  const loadInterests = async () => {
    if (!requireUser()) return;
    const res = await fetch(`${apiBase}/api/v1/recipes/me/interests?size=50`, { headers: authHeaders() });
    if (!res.ok) throw new Error(`관심 레시피 조회 실패 (${res.status})`);
    const data = await res.json() as { items: Recipe[] };
    setInterests(data.items);
  };

  const loadDetail = async (recipeId: string) => {
    setLoading(true);
    setReadiness(null);
    try {
      const headers = userId.trim() ? { "X-User-Id": userId.trim() } : undefined;
      const [recipeResponse, commentsResponse] = await Promise.all([
        fetch(`${apiBase}/api/v1/recipes/${recipeId}`, { headers }),
        fetch(`${apiBase}/api/v1/recipes/${recipeId}/comments?size=50`)
      ]);
      if (!recipeResponse.ok) throw new Error(`레시피 상세 조회 실패 (${recipeResponse.status})`);
      if (!commentsResponse.ok) throw new Error(`댓글 조회 실패 (${commentsResponse.status})`);
      const detail = await recipeResponse.json() as Recipe;
      const comments = await commentsResponse.json() as { items: RecipeComment[] };
      setSelectedRecipe(detail);
      setDetailComments(comments.items);
      if (detail.viewer_interested && userId.trim()) {
        const readinessResponse = await fetch(
          `${apiBase}/api/v1/recipes/me/interests/${recipeId}/readiness`,
          { headers: authHeaders() }
        );
        if (readinessResponse.ok) setReadiness(await readinessResponse.json() as ReadinessDetail);
      }
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    if (tab === "browse") loadRecipes().catch((e: Error) => setMessage(e.message));
    if (tab === "interests" && userId.trim()) loadInterests().catch((e: Error) => setMessage(e.message));
  }, [tab]);

  const toggleInteraction = async (recipe: Recipe, kind: "likes" | "interests") => {
    if (!requireUser()) return;
    const active = kind === "likes" ? !!recipe.viewer_liked : !!recipe.viewer_interested;
    const res = await fetch(`${apiBase}/api/v1/recipes/${recipe.id}/${kind}`, {
      method: active ? "DELETE" : "PUT",
      headers: authHeaders()
    });
    if (!res.ok) throw new Error(`처리 실패 (${res.status})`);
    const state = await res.json() as { active: boolean; count: number };
    const patch = kind === "likes"
      ? { viewer_liked: state.active, like_count: state.count }
      : { viewer_interested: state.active, interest_count: state.count };
    setRecipes((prev) => prev.map((item) => item.id === recipe.id ? { ...item, ...patch } : item));
    setInterests((prev) => kind === "interests" && !state.active
      ? prev.filter((item) => item.id !== recipe.id)
      : prev.map((item) => item.id === recipe.id ? { ...item, ...patch } : item));
    setSelectedRecipe((prev) => prev?.id === recipe.id ? { ...prev, ...patch } : prev);
    if (kind === "interests") {
      if (state.active) {
        const response = await fetch(
          `${apiBase}/api/v1/recipes/me/interests/${recipe.id}/readiness`,
          { headers: authHeaders() }
        );
        if (response.ok) setReadiness(await response.json() as ReadinessDetail);
      } else {
        setReadiness(null);
      }
    }
    setMessage(state.active ? (kind === "likes" ? "좋아요에 반영했습니다." : "관심 레시피에 저장했습니다.") : "목록에서 해제했습니다.");
  };

  const submitComment = async (recipeId: string) => {
    if (!requireUser() || !comment.trim()) return;
    const res = await fetch(`${apiBase}/api/v1/recipes/${recipeId}/comments`, {
      method: "POST", headers: authHeaders(), body: JSON.stringify({ content: comment.trim() })
    });
    if (!res.ok) throw new Error(`댓글 등록 실패 (${res.status})`);
    const created = await res.json() as RecipeComment;
    setRecipes((prev) => prev.map((item) => item.id === recipeId ? { ...item, comment_count: (item.comment_count || 0) + 1 } : item));
    setSelectedRecipe((prev) => prev?.id === recipeId ? { ...prev, comment_count: (prev.comment_count || 0) + 1 } : prev);
    setDetailComments((prev) => [created, ...prev]);
    setComment("");
    setCommentRecipeId(null);
    setMessage("댓글을 등록했습니다.");
  };

  const openReadiness = async (recipeId: string) => {
    if (!requireUser()) return;
    setLoading(true);
    setReadiness(null);
    try {
      const res = await fetch(`${apiBase}/api/v1/recipes/me/interests/${recipeId}/readiness`, { headers: authHeaders() });
      if (!res.ok) throw new Error(`재료 비교 실패 (${res.status})`);
      setReadiness(await res.json() as ReadinessDetail);
    } finally {
      setLoading(false);
    }
  };

  const updateIngredient = (index: number, patch: Partial<IngredientDraft>) => {
    setIngredients((prev) => prev.map((item, i) => i === index ? { ...item, ...patch } : item));
  };

  const updateStep = (index: number, patch: Partial<StepDraft>) => {
    setSteps((prev) => prev.map((item, i) => i === index ? { ...item, ...patch } : item));
  };

  const uploadImage = async (file: File, onUploaded: (url: string) => void) => {
    if (!requireUser()) return;
    const form = new FormData();
    form.append("file", file);
    setLoading(true);
    try {
      const res = await fetch(`${apiBase}/api/v1/recipes/images`, {
        method: "POST",
        headers: { "X-User-Id": userId.trim() },
        body: form
      });
      if (!res.ok) throw new Error(`사진 업로드 실패 (${res.status}): ${await res.text()}`);
      const data = await res.json() as { url: string };
      onUploaded(data.url);
      setMessage("사진을 업로드했습니다.");
    } finally {
      setLoading(false);
    }
  };

  const submitRecipe = async () => {
    if (!requireUser()) return;
    setLoading(true);
    setMessage("");
    try {
      const nutritionPayload = Object.fromEntries(
        Object.entries(nutrition)
          .filter(([, value]) => value.trim() !== "")
          .map(([key, value]) => [key, Number(value)])
      );
      const payload = {
        title, description, servings: Number(servings), cooking_time_minutes: Number(minutes),
        difficulty: "중", cover_image_url: cover, tags: ["회원레시피"], publish: true,
        ...(Object.keys(nutritionPayload).length ? { nutrition: nutritionPayload } : {}),
        ingredients: ingredients.map((item) => ({ ...item, quantity: Number(item.quantity) })),
        steps: steps.map((step, index) => ({ step_number: index + 1, instruction: step.instruction, images: [step.image] }))
      };
      const res = await fetch(`${apiBase}/api/v1/recipes/member`, {
        method: "POST", headers: authHeaders(), body: JSON.stringify(payload)
      });
      if (!res.ok) throw new Error(`레시피 등록 실패 (${res.status}): ${await res.text()}`);
      const created = await res.json() as Recipe;
      setMessage(`“${created.title}” 레시피를 등록했습니다.`);
      setTitle(""); setDescription(""); setCover("");
      setIngredients([{ name: "", quantity: "", unit: "g", optional: false }]);
      setSteps([{ instruction: "", image: "" }]);
      setNutrition({ ...EMPTY_NUTRITION });
      setTab("browse");
    } finally {
      setLoading(false);
    }
  };

  return (
    <>
      <section className="card communityHeader">
        <label>회원 ID</label>
        <input value={userId} onChange={(e) => setUserId(e.target.value)} placeholder="Mongo userId" />
        <div className="communityTabs">
          <button className={tab === "browse" ? "active" : ""} onClick={() => { setSelectedRecipe(null); setTab("browse"); }}>둘러보기</button>
          <button className={tab === "interests" ? "active" : ""} onClick={() => { setSelectedRecipe(null); setTab("interests"); }}>관심 레시피</button>
          <button className={tab === "upload" ? "active" : ""} onClick={() => { setSelectedRecipe(null); setTab("upload"); }}>레시피 등록</button>
        </div>
        {message && <p className="communityMessage">{message}</p>}
      </section>

      {tab === "browse" && selectedRecipe && <section className="recipeDetail">
        <button className="detailBackButton" onClick={() => { setSelectedRecipe(null); setReadiness(null); }}>← 레시피 목록</button>
        <article className="card detailHero">
          {selectedRecipe.image_url && <img src={selectedRecipe.image_url} alt={selectedRecipe.title} className="detailCover" />}
          <div className="detailBody">
            <div className="detailTags">
              {selectedRecipe.cuisine && <span>{selectedRecipe.cuisine}</span>}
              {(selectedRecipe.tags || []).slice(0, 4).map((tag) => <span key={tag}>#{tag}</span>)}
            </div>
            <h2>{selectedRecipe.title}</h2>
            {selectedRecipe.description && <p>{selectedRecipe.description}</p>}
            <div className="recipeMeta">
              <span>{selectedRecipe.cooking_time || "시간 미등록"}</span>
              <span>난이도 {selectedRecipe.difficulty || "-"}</span>
            </div>
            <div className="reactionRow">
              <button className={selectedRecipe.viewer_liked ? "active" : ""} onClick={() => toggleInteraction(selectedRecipe, "likes").catch((e: Error) => setMessage(e.message))}>♥ {selectedRecipe.like_count || 0}</button>
              <button onClick={() => document.getElementById("recipe-comments")?.scrollIntoView({ behavior: "smooth" })}>댓글 {selectedRecipe.comment_count || 0}</button>
              <button className={selectedRecipe.viewer_interested ? "active" : ""} onClick={() => toggleInteraction(selectedRecipe, "interests").catch((e: Error) => setMessage(e.message))}>★ 관심 {selectedRecipe.interest_count || 0}</button>
            </div>
          </div>
        </article>

        {readiness && <section className="card readinessCard">
          <h3>내 재료 준비 상태</h3>
          <div className={readiness.readiness.can_cook ? "cookState ready" : "cookState shortage"}>
            {readiness.readiness.can_cook ? "지금 바로 만들 수 있어요" : `${readiness.readiness.shortage_count}개 재료가 부족해요`}
          </div>
          <div className="availabilityList">{readiness.readiness.ingredients.map((item) => <div className={`availability ${item.status}`} key={item.name}><div><strong>{item.name}</strong><span>{statusLabel[item.status]}</span></div><p>필요 {item.required_quantity ?? "?"}{item.required_unit || ""} · 보유 {item.available_quantity ?? 0}{item.required_unit || ""}{(item.shortage_quantity || 0) > 0 && <b> · 부족 {item.shortage_quantity}{item.required_unit}</b>}</p></div>)}</div>
        </section>}

        <section className="card detailSection">
          <h3>재료</h3>
          <ul className="detailIngredientList">
            {(selectedRecipe.ingredients || []).map((item, index) => <li key={`${item.name}-${index}`}>
              <div><strong>{item.name}</strong>{item.optional && <small>선택</small>}</div>
              <span>
                {item.amount || (item.quantity != null ? `${item.quantity}${item.unit || ""}` : "적당량")}
                {item.note && ` (${item.note})`}
              </span>
            </li>)}
          </ul>
        </section>

        {selectedRecipe.nutrition && NUTRITION_LABELS.some(([key]) => selectedRecipe.nutrition?.[key] != null && selectedRecipe.nutrition?.[key] !== "") && <section className="card detailSection">
          <h3>영양성분</h3>
          <p className="sectionHint">등록된 값만 표시됩니다.</p>
          <div className="nutritionGrid">
            {NUTRITION_LABELS.map(([key, label, unit]) => {
              const value = selectedRecipe.nutrition?.[key];
              return value != null && value !== "" ? <div key={key}><span>{label}</span><strong>{value}{unit}</strong></div> : null;
            })}
          </div>
        </section>}

        <section className="card detailSection">
          <h3>조리 단계</h3>
          <div className="detailSteps">
            {(selectedRecipe.steps || []).map((step) => <article key={step.step_number} className="detailStep">
              <span className="stepBadge">STEP {step.step_number}</span>
              <p>{step.instruction}</p>
              {(step.images || []).map((url, index) => <img key={`${url}-${index}`} src={url} alt={`${step.step_number}단계 조리 사진`} />)}
            </article>)}
          </div>
        </section>

        <section className="card detailSection" id="recipe-comments">
          <h3>댓글 <small>{selectedRecipe.comment_count || 0}</small></h3>
          <div className="commentComposer"><input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="댓글을 입력하세요" /><button onClick={() => submitComment(selectedRecipe.id).catch((e: Error) => setMessage(e.message))}>등록</button></div>
          <div className="commentList">{detailComments.length ? detailComments.map((item) => <article key={item.id}><strong>{item.nickname || item.user_id}</strong><p>{item.content}</p></article>) : <p className="sectionHint">첫 댓글을 남겨보세요.</p>}</div>
        </section>

        {selectedRecipe.source_type === "PUBLIC_API" && <p className="sourceAttribution">출처: 식품안전나라 조리식품 레시피 DB</p>}
      </section>}

      {tab === "browse" && !selectedRecipe && recipes.map((recipe) => (
        <article className="card recipeCommunityCard" key={recipe.id}>
          {recipe.image_url && <img src={recipe.image_url} alt="" className="recipeCover" />}
          <h2>{recipe.title}</h2><p>{recipe.description}</p>
          <div className="recipeMeta"><span>{recipe.cooking_time || "시간 미등록"}</span><span>난이도 {recipe.difficulty || "-"}</span></div>
          <div className="reactionRow">
            <button className={recipe.viewer_liked ? "active" : ""} onClick={() => toggleInteraction(recipe, "likes").catch((e: Error) => setMessage(e.message))}>♥ {recipe.like_count || 0}</button>
            <button onClick={() => setCommentRecipeId(recipe.id)}>댓글 {recipe.comment_count || 0}</button>
            <button className={recipe.viewer_interested ? "active" : ""} onClick={() => toggleInteraction(recipe, "interests").catch((e: Error) => setMessage(e.message))}>★ 관심 {recipe.interest_count || 0}</button>
          </div>
          <button className="detailOpenButton" onClick={() => loadDetail(recipe.id).catch((e: Error) => setMessage(e.message))}>레시피 상세 보기</button>
          {commentRecipeId === recipe.id && <div className="commentComposer"><input value={comment} onChange={(e) => setComment(e.target.value)} placeholder="댓글을 입력하세요" /><button onClick={() => submitComment(recipe.id).catch((e: Error) => setMessage(e.message))}>등록</button></div>}
        </article>
      ))}

      {tab === "interests" && <>
        {interests.map((recipe) => <article className="card interestCard" key={recipe.id}><div><strong>{recipe.title}</strong><p>{recipe.description}</p></div><div className="interestActions"><button onClick={() => { setTab("browse"); loadDetail(recipe.id).catch((e: Error) => setMessage(e.message)); }}>상세 보기</button><button onClick={() => openReadiness(recipe.id).catch((e: Error) => setMessage(e.message))}>재료 확인</button></div></article>)}
        {loading && <section className="card">재고와 레시피를 비교하는 중...</section>}
        {readiness && <section className="card readinessCard">
          <h2>{readiness.recipe.title}</h2>
          <div className={readiness.readiness.can_cook ? "cookState ready" : "cookState shortage"}>{readiness.readiness.can_cook ? "지금 바로 만들 수 있어요" : `${readiness.readiness.shortage_count}개 재료를 채워야 해요`}</div>
          <div className="availabilityList">{readiness.readiness.ingredients.map((item) => <div className={`availability ${item.status}`} key={item.name}><div><strong>{item.name}</strong><span>{statusLabel[item.status]}</span></div><p>필요 {item.required_quantity ?? "?"}{item.required_unit || ""} · 보유 {item.available_quantity ?? 0}{item.required_unit || ""}{(item.shortage_quantity || 0) > 0 && <b> · 부족 {item.shortage_quantity}{item.required_unit}</b>}</p></div>)}</div>
        </section>}
      </>}

      {tab === "upload" && <section className="card uploadForm">
        <h2>내 레시피 등록</h2>
        <label>레시피명</label><input value={title} onChange={(e) => setTitle(e.target.value)} />
        <label>소개</label><textarea value={description} onChange={(e) => setDescription(e.target.value)} />
        <label>대표 사진</label><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadImage(file, setCover).catch((err: Error) => setMessage(err.message)); }} />
        {cover && <img src={cover} alt="대표 사진 미리보기" className="uploadPreview" />}
        <input value={cover} onChange={(e) => setCover(e.target.value)} placeholder="업로드된 대표 사진 URL" />
        <div className="twoCols"><div><label>인분</label><input type="number" min="1" value={servings} onChange={(e) => setServings(e.target.value)} /></div><div><label>조리시간(분)</label><input type="number" min="1" value={minutes} onChange={(e) => setMinutes(e.target.value)} /></div></div>
        <div className="optionalSectionHeader"><h3>영양성분</h3><span>선택 입력</span></div>
        <p className="sectionHint">모르는 항목은 비워두세요. 입력한 값만 레시피에 표시됩니다.</p>
        <div className="nutritionEditor">
          {NUTRITION_LABELS.map(([key, label, unit]) => <label key={key}>{label} ({unit})<input type="number" min="0" step="0.01" value={nutrition[key]} onChange={(e) => setNutrition((prev) => ({ ...prev, [key]: e.target.value }))} /></label>)}
        </div>
        <h3>재료</h3>{ingredients.map((item, index) => <div className="ingredientEditor" key={index}><input value={item.name} onChange={(e) => updateIngredient(index, { name: e.target.value })} placeholder="재료명" /><input type="number" min="0.01" step="0.01" value={item.quantity} onChange={(e) => updateIngredient(index, { quantity: e.target.value })} placeholder="수량" /><select value={item.unit} onChange={(e) => updateIngredient(index, { unit: e.target.value })}>{UNIT_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}</select><button className="removeButton" onClick={() => setIngredients((prev) => prev.filter((_, i) => i !== index))}>삭제</button></div>)}
        <button className="secondaryButton" onClick={() => setIngredients((prev) => [...prev, { name: "", quantity: "", unit: "g", optional: false }])}>재료 추가</button>
        <h3>조리 단계</h3>{steps.map((step, index) => <div className="stepEditor" key={index}><strong>{index + 1}단계</strong><textarea value={step.instruction} onChange={(e) => updateStep(index, { instruction: e.target.value })} placeholder="조리 설명" /><input type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => { const file = e.target.files?.[0]; if (file) uploadImage(file, (url) => updateStep(index, { image: url })).catch((err: Error) => setMessage(err.message)); }} />{step.image && <img src={step.image} alt={`${index + 1}단계 사진`} className="uploadPreview" />}<input value={step.image} onChange={(e) => updateStep(index, { image: e.target.value })} placeholder="업로드된 단계 사진 URL (필수)" /><button className="removeButton" onClick={() => setSteps((prev) => prev.filter((_, i) => i !== index))}>단계 삭제</button></div>)}
        <button className="secondaryButton" onClick={() => setSteps((prev) => [...prev, { instruction: "", image: "" }])}>단계 추가</button>
        <button disabled={loading} onClick={() => submitRecipe().catch((e: Error) => setMessage(e.message))}>{loading ? "등록 중..." : "레시피 공개하기"}</button>
      </section>}
    </>
  );
}
