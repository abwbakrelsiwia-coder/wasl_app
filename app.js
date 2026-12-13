import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updatePassword, signOut, onAuthStateChanged, sendPasswordResetEmail, deleteUser
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, addDoc, updateDoc, Bytes, Timestamp,
  collection, query, where, getDocs, orderBy, limit,
  onSnapshot, serverTimestamp, arrayUnion, arrayRemove, increment, runTransaction, writeBatch, deleteDoc
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";
import { getFunctions, httpsCallable } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-functions.js";

const firebaseConfig = {
  apiKey: "AIzaSyCihBRMM-m5htiKUb7eWWOvU8Za2meV3m4",
  authDomain: "wasl-app-d8383.firebaseapp.com",
  projectId: "wasl-app-d8383",
  storageBucket: "wasl-app-d8383.firebasestorage.app",
  messagingSenderId: "1011438958582",
  appId: "1:1011438958582:web:2d9b7114bc29ef717739d7",
  measurementId: "G-ZPF3KFZ951"
};
// ===== إعدادات اختيارية =====
// الإرسال التلقائي للإيميل عبر EmailJS (اتركها فارغة لإظهار نافذة النسخ اليدوي)
const EMAILJS = { serviceId: "service_htcg8v9", templateId: "template_js0553g", publicKey: "YRldbgD_-Nbkr5YtS" };
// رابط الدعم المباشر (مثال: https://t.me/username) - اختياري
const SUPPORT_LINK = "";

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);
const fns = getFunctions(app, "us-central1");
const askAI = httpsCallable(fns, "askWaslAI");
const submitAnswerFn = httpsCallable(fns, "submitChallengeAnswer");
const publishNowFn = httpsCallable(fns, "publishQuestionNow");
const secureOldFn = httpsCallable(fns, "secureOldChallenges");

const secondaryApp = initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = getAuth(secondaryApp);

const $ = (id) => document.getElementById(id);

// تبويبات الإدارة (تفويض الأحداث: تعمل حتى لو حصل خطأ لاحقًا في الملف)
document.addEventListener("click", (e) => {
  const b = e.target.closest && e.target.closest(".admin-tab");
  if (b) switchAdminTab(b.dataset.admin);
});
// العد التنازلي للانطلاق (27 ديسمبر 2026 الساعة 12 ظهرًا بتوقيت القاهرة) - عدّل التاريخ من هنا
const LAUNCH_AT = new Date("2026-12-27T12:00:00+02:00");
function tickLaunch() {
  const diff = LAUNCH_AT.getTime() - Date.now();
  document.querySelectorAll(".launch-countdown").forEach((box) => {
    if (diff <= 0) {
      box.classList.add("done");
      box.querySelector(".lc-title").textContent = "🚀 انطلق وصل!";
      return;
    }
    const pad = (n) => String(n).padStart(2, "0");
    box.querySelector(".lc-d").textContent = Math.floor(diff / 86400000);
    box.querySelector(".lc-h").textContent = pad(Math.floor((diff % 86400000) / 3600000));
    box.querySelector(".lc-m").textContent = pad(Math.floor((diff % 3600000) / 60000));
    box.querySelector(".lc-s").textContent = pad(Math.floor((diff % 60000) / 1000));
  });
}
tickLaunch();
setInterval(tickLaunch, 1000);

// إظهار أي خطأ جافاسكريبت على الشاشة للمساعدة في التشخيص
window.addEventListener("error", (e) => showToast("خطأ في الصفحة: " + (e.message || "").slice(0, 120)));
window.addEventListener("unhandledrejection", (e) => showToast("خطأ: " + String((e.reason && e.reason.message) || e.reason || "").slice(0, 120)));

let currentUserData = null;
let unsubPosts = null;
let unsubChallenges = null;
let unsubUsers = null;
let unsubMyChats = null;
let unsubRoomMsgs = null;
let unsubNews = null;
let unsubPendingCount = null;
let unsubLeaderboard = null;
let aiHistory = [];

// متغيرات الدردشة الخاصة المشفرة
let allUsersCache = [];
let profilesMap = {};
let myChatsMap = {};
let activeChatId = null;
let activeCryptoKey = null;

// متغيرات الصورة والصوت
let selectedPostImage = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;
let recordTimer = null;

function escapeHtml(str = "") {
  return str.replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
}

function safeDataUrl(str, prefix) {
  return typeof str === "string" && str.startsWith(prefix) && /^[A-Za-z0-9+/=:;,.\-_]+$/.test(str) ? str : "";
}

function bytesToB64(bytes) {
  let s = "";
  for (let i = 0; i < bytes.length; i += 0x8000) {
    s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  }
  return btoa(s);
}

function authErrorMsg(code = "") {
  const map = {
    "auth/invalid-credential": "اسم المستخدم أو كلمة المرور غير صحيحة.",
    "auth/wrong-password": "اسم المستخدم أو كلمة المرور غير صحيحة.",
    "auth/user-not-found": "اسم المستخدم أو كلمة المرور غير صحيحة.",
    "auth/too-many-requests": "محاولات كثيرة، حاول لاحقًا.",
    "auth/network-request-failed": "تعذر الاتصال بالإنترنت.",
    "auth/user-disabled": "هذا الحساب معطّل."
  };
  return map[code] || "تعذر تسجيل الدخول، حاول مرة أخرى.";
}

function showToast(msg) {
  const t = $("toast");
  t.textContent = msg;
  t.classList.remove("hidden");
  setTimeout(() => t.classList.add("hidden"), 4000);
}

function showView(viewId) {
  ["view-auth", "view-force-password", "view-home", "view-admin"].forEach(id => {
    $(id).classList.toggle("hidden", id !== viewId);
  });
}

// ==================== التشفير AES-256-GCM ====================
function generateRandomKeyBase64() {
  const raw = crypto.getRandomValues(new Uint8Array(32));
  return btoa(String.fromCharCode(...raw));
}

async function importAesKey(base64Key) {
  const raw = Uint8Array.from(atob(base64Key), c => c.charCodeAt(0));
  return crypto.subtle.importKey("raw", raw, { name: "AES-GCM" }, false, ["encrypt", "decrypt"]);
}

async function encryptPayload(cryptoKey, plainText) {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const encoded = new TextEncoder().encode(plainText);
  const cipherBuf = await crypto.subtle.encrypt({ name: "AES-GCM", iv }, cryptoKey, encoded);
  return {
    iv: btoa(String.fromCharCode(...iv)),
    ciphertext: bytesToB64(new Uint8Array(cipherBuf))
  };
}

async function decryptPayload(cryptoKey, ciphertextB64, ivB64) {
  try {
    const iv = Uint8Array.from(atob(ivB64), c => c.charCodeAt(0));
    const cipherBytes = Uint8Array.from(atob(ciphertextB64), c => c.charCodeAt(0));
    const plainBuf = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, cryptoKey, cipherBytes);
    return new TextDecoder().decode(plainBuf);
  } catch {
    return "🔒 [تعذر فك تشفير الرسالة]";
  }
}

// التبديل بين تبويبات البوابة
document.querySelectorAll(".tab-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".tab-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    const target = btn.dataset.tab;
    $("form-login").classList.toggle("hidden", target !== "login");
    $("form-join").classList.toggle("hidden", target !== "join");
    $("tab-track").classList.toggle("hidden", target !== "track");
  });
});

// التبديل بين أقسام الصفحة الرئيسية
document.querySelectorAll(".nav-btn").forEach(btn => {
  btn.addEventListener("click", () => {
    document.querySelectorAll(".nav-btn").forEach(b => b.classList.remove("active"));
    btn.classList.add("active");
    const tab = btn.dataset.homeTab;
    ["posts", "challenges", "leaderboard", "news", "chat", "ai"].forEach((t) => $("home-" + t)?.classList.toggle("hidden", tab !== t));
  });
});

// حساب العمر
function calculateAge(dobStr) {
  const d = new Date(dobStr);
  if (isNaN(d)) return 0;
  const n = new Date();
  let age = n.getFullYear() - d.getFullYear();
  const m = n.getMonth() - d.getMonth();
  if (m < 0 || (m === 0 && n.getDate() < d.getDate())) age--;
  return age;
}

$("join-dob").addEventListener("change", (e) => {
  const age = calculateAge(e.target.value);
  $("age-preview").textContent = age >= 16
    ? `العمر المحسوب: ${age} سنة (مسموح)`
    : `العمر المحسوب: ${age} سنة (الحد الأدنى 16 سنة)`;
});

$("btn-suggest-user").addEventListener("click", () => {
  $("join-username").value = `wasl_${Math.floor(1000 + Math.random() * 9000)}`;
});

// إرسال طلب الانضمام
$("form-join").addEventListener("submit", async (e) => {
  e.preventDefault();
  const name = $("join-name").value.trim();
  const dob = $("join-dob").value;
  const email = $("join-email").value.trim().toLowerCase();
  const insta = $("join-insta").value.trim();
  const tele = $("join-tele").value.trim();
  const interests = $("join-interests").value.trim();
  const username = $("join-username").value.trim().toLowerCase().replace(/\s+/g, "");

  if (calculateAge(dob) < 16) return showToast("عذرًا، الحد الأدنى للعمر هو 16 سنة.");
  if (!insta && !tele) return showToast("يجب إدخال حساب Instagram أو Telegram على الأقل.");
  if (!/^[a-z0-9_.]{3,20}$/.test(username)) return showToast("اسم المستخدم: 3-20 حرفًا إنجليزيًا أو أرقامًا أو _ .");

  try {
    const userRef = doc(db, "usernames", username);
    const existing = await getDoc(userRef);
    if (existing.exists() && existing.data().status !== "rejected") return showToast("اسم المستخدم محجوز بالفعل.");

    const reqRef = doc(collection(db, "join_requests"));
    await runTransaction(db, async (tx) => {
      const check = await tx.get(userRef);
      if (check.exists() && check.data().status !== "rejected") throw new Error("USERNAME_TAKEN");
      tx.set(reqRef, {
        name, dob, age: calculateAge(dob), email,
        socialLinks: { instagram: insta, telegram: tele },
        interests, requestedUsername: username,
        status: "pending", createdAt: serverTimestamp()
      });
      tx.set(userRef, { email, requestId: reqRef.id, status: "reserved" });
    });

    $("form-join").reset();
    showToast("تم إرسال طلبك بنجاح! طلبك الآن قيد المراجعة.");
  } catch (err) {
    showToast(err.message === "USERNAME_TAKEN" ? "اسم المستخدم محجوز بالفعل." : "تعذر إرسال الطلب: " + err.message);
  }
});

// متابعة حالة الطلب
$("btn-track").addEventListener("click", async () => {
  const val = $("track-input").value.trim().toLowerCase();
  if (!val) return;
  const resBox = $("track-result");
  resBox.classList.remove("hidden");
  resBox.textContent = "جاري البحث...";

  if (val.includes("@")) {
    resBox.textContent = "تابع طلبك باسم المستخدم الذي اخترته وقت التقديم.";
    return;
  }
  try {
    const u = await getDoc(doc(db, "usernames", val));
    const rid = u.exists() ? u.data().requestId : null;
    const rs = rid ? await getDoc(doc(db, "join_requests", rid)) : null;
    if (!rs || !rs.exists()) {
      resBox.textContent = "لم يتم العثور على طلب بهذا الاسم.";
      return;
    }
    const req = rs.data();
    const statusMap = {
      pending: "⏳ طلبك قيد المراجعة",
      approved: "✅ تم قبول طلبك! راجع بريدك لبيانات الدخول.",
      rejected: "❌ نعتذر، لم يتم قبول الطلب حاليًا."
    };
    resBox.innerHTML = `<strong>${escapeHtml(req.name)}</strong><br>${statusMap[req.status] || ""}`;
  } catch {
    resBox.textContent = "تعذر الاستعلام الآن، حاول لاحقًا.";
  }
});

// تسجيل الدخول
$("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("login-username").value.trim().toLowerCase();
  const password = $("login-password").value;

  try {
    const uSnap = await getDoc(doc(db, "usernames", username));
    if (!uSnap.exists()) return showToast("اسم المستخدم أو كلمة المرور غير صحيحة.");
    await signInWithEmailAndPassword(auth, uSnap.data().email, password);
  } catch (err) {
    showToast(authErrorMsg(err.code));
  }
});

// نسيت كلمة المرور
$("btn-forgot").addEventListener("click", async () => {
  const username = $("login-username").value.trim().toLowerCase();
  if (!username) return showToast("اكتب اسم المستخدم أولًا ثم اضغط «نسيت كلمة المرور».");
  try {
    const u = await getDoc(doc(db, "usernames", username));
    if (u.exists()) await sendPasswordResetEmail(auth, u.data().email);
  } catch {}
  showToast("إن كان الحساب موجودًا فقد أُرسل رابط إعادة التعيين إلى بريده.");
});

// تنظيف حالة الجلسة عند الخروج
function resetSessionState() {
  [unsubPosts, unsubChallenges, unsubUsers, unsubMyChats, unsubRoomMsgs, unsubNews, unsubPendingCount, unsubLeaderboard].forEach((u) => u && u());
  unsubPosts = unsubChallenges = unsubUsers = unsubMyChats = unsubRoomMsgs = unsubNews = unsubPendingCount = unsubLeaderboard = null;
  aiHistory = [];
  $("btn-admin-panel").textContent = "لوحة الإدارة";
  currentUserData = null;
  allUsersCache = [];
  profilesMap = {};
  myChatsMap = {};
  activeChatId = null;
  activeCryptoKey = null;
  clearTimeout(recordTimer);
  if (isRecording && mediaRecorder) {
    try {
      mediaRecorder.onstop = null;
      mediaRecorder.stop();
      mediaRecorder.stream.getTracks().forEach((t) => t.stop());
    } catch {}
  }
  isRecording = false;
  $("btn-record-voice").classList.remove("recording");
  $("btn-record-voice").textContent = "🎤";
  $("recording-status").classList.add("hidden");
  ["posts-list", "challenges-list", "leaderboard-list", "chat-users-list", "chat-messages", "news-list", "ai-messages"].forEach((id) => { const el = $(id); if (el) el.innerHTML = ""; });
  $("chat-room-view").classList.add("hidden");
  $("chat-users-view").classList.remove("hidden");
  $("form-login").reset();
  document.querySelector('.nav-btn[data-home-tab="posts"]').click();
}

// مراقبة حالة المستخدم
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    resetSessionState();
    $("user-header-actions").classList.add("hidden");
    $("btn-admin-panel").classList.add("hidden");
    $("btn-support").classList.add("hidden");
    showView("view-auth");
    return;
  }

  const userDoc = await getDoc(doc(db, "users", user.uid));
  if (!userDoc.exists()) {
    showToast("بيانات الحساب غير موجودة، تواصل مع الإدارة.");
    await signOut(auth);
    return;
  }
  currentUserData = { uid: user.uid, ...userDoc.data() };
  setDoc(doc(db, "public_profiles", user.uid), {
    uid: user.uid,
    displayName: currentUserData.displayName || "",
    username: currentUserData.username || ""
  }, { merge: true }).catch(() => {});

  $("user-header-actions").classList.remove("hidden");
  $("btn-support").classList.remove("hidden");
  $("btn-admin-panel").classList.toggle("hidden", currentUserData.role !== "admin");
  $("admin-add-challenge").classList.toggle("hidden", currentUserData.role !== "admin");
  $("admin-add-news").classList.toggle("hidden", currentUserData.role !== "admin");

  if (currentUserData.mustChangePassword) {
    showView("view-force-password");
  } else {
    updateUserBanner();
    showView("view-home");
    startRealtimeFeeds();
  }
});

function updateUserBanner() {
  if (!currentUserData) return;
  $("welcome-name").textContent = `أهلاً بك، ${currentUserData.displayName}`;
  const pts = currentUserData.totalPoints || 0;
  $("welcome-stats").textContent = `المستوى ${Math.floor(pts / 100) + 1} • ${pts} نقطة`;
}

// تغيير كلمة المرور الإجباري
$("form-change-pass").addEventListener("submit", async (e) => {
  e.preventDefault();
  const newPass = $("new-password").value;
  try {
    await updatePassword(auth.currentUser, newPass);
    await updateDoc(doc(db, "users", auth.currentUser.uid), { mustChangePassword: false });
    currentUserData.mustChangePassword = false;
    showToast("تم تحديث كلمة المرور بنجاح!");
    updateUserBanner();
    showView("view-home");
    startRealtimeFeeds();
  } catch (err) {
    showToast("خطأ: " + err.message);
  }
});

$("btn-logout").addEventListener("click", () => signOut(auth));

// ==================== ضغط الصور قبل النشر ====================
function compressImage(file, maxWidth = 800, quality = 0.65) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = (event) => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement("canvas");
        let w = img.width;
        let h = img.height;
        if (w > maxWidth) {
          h = Math.round((h * maxWidth) / w);
          w = maxWidth;
        }
        canvas.width = w;
        canvas.height = h;
        canvas.getContext("2d").drawImage(img, 0, 0, w, h);
        resolve(canvas.toDataURL("image/jpeg", quality));
      };
      img.onerror = reject;
      img.src = event.target.result;
    };
    reader.onerror = reject;
    reader.readAsDataURL(file);
  });
}

$("post-image-input").addEventListener("change", async (e) => {
  const file = e.target.files[0];
  if (!file) return;
  try {
    selectedPostImage = await compressImage(file);
    $("post-img-preview").src = selectedPostImage;
    $("post-img-preview-box").classList.remove("hidden");
  } catch {
    showToast("تعذر قراءة الصورة، جرّب صورة أخرى.");
  }
});

$("btn-remove-img").addEventListener("click", () => {
  selectedPostImage = null;
  $("post-image-input").value = "";
  $("post-img-preview-box").classList.add("hidden");
});

// ==================== المنشورات والتحديات والدردشة الخاصة ====================
function startRealtimeFeeds() {
  // 1. المنشورات
  if (unsubPosts) unsubPosts();
  const qPosts = query(collection(db, "posts"), orderBy("createdAt", "desc"), limit(50));
  unsubPosts = onSnapshot(qPosts, (snap) => {
    const list = $("posts-list");
    if (snap.empty) {
      list.innerHTML = `<div class="card"><p class="hint">لا توجد منشورات بعد. كن أول من ينشر!</p></div>`;
      return;
    }
    list.innerHTML = "";
    snap.forEach((docSnap) => {
      const p = docSnap.data();
      const likes = p.likes || [];
      const isLiked = currentUserData && likes.includes(currentUserData.uid);
      const el = document.createElement("div");
      el.className = "post-card";
      el.innerHTML = `
        <div class="post-header">
          <div>
            <span class="post-author profile-link" data-uid="${escapeHtml(p.authorUid || "")}">${escapeHtml(p.authorName)}</span>
            <span class="post-username">@${escapeHtml(p.authorUsername)}</span>
          </div>
        </div>
        ${p.content ? `<div class="post-body">${escapeHtml(p.content)}</div>` : ""}
        ${safeDataUrl(p.imageUrl, "data:image/") ? `<img src="${safeDataUrl(p.imageUrl, "data:image/")}" class="post-img" alt="صورة المنشور" />` : ""}
        <div class="post-actions">
          <button class="btn-like ${isLiked ? "liked" : ""}">❤️ ${likes.length}</button>
        </div>
      `;
      el.querySelector(".btn-like").onclick = () => toggleLike(docSnap.id, isLiked);
      list.appendChild(el);
    });
  });

  // 2. التحديات (اختيار من متعدد)
  if (unsubChallenges) unsubChallenges();
  unsubChallenges = onSnapshot(query(collection(db, "challenges"), orderBy("createdAt", "desc")), (snap) => {
    const list = $("challenges-list");
    if (snap.empty) { list.innerHTML = `<div class="card"><p class="hint">لا توجد تحديات حالية.</p></div>`; return; }
    list.innerHTML = "";
    snap.forEach((docSnap) => {
      const c = docSnap.data(), options = Array.isArray(c.options) ? c.options : [];
      const done = (c.answeredBy || []).includes(currentUserData.uid);
      const el = document.createElement("div"); el.className = "challenge-card";
      el.innerHTML = `<div class="challenge-top"><h4>${escapeHtml(c.title || "تحدٍ جديد")}</h4><span class="challenge-points">+${Number(c.points)||0} نقطة</span></div><p class="challenge-desc">${escapeHtml(c.description||"")}</p>${options.length===4 ? `<div class="challenge-options">${options.map((o,i)=>`<label class="challenge-option"><input type="radio" name="challenge-${docSnap.id}" value="${i}" ${done?"disabled":""}><span>${escapeHtml(String(o))}</span></label>`).join("")}</div><button class="btn-primary btn-sm btn-submit-answer" ${done?"disabled":""}>${done?"✅ تمت الإجابة واحتساب النقاط":"تأكيد الإجابة"}</button>` : `<p class="challenge-error">هذا التحدي قديم ولا يحتوي على اختيارات.</p>`}`;
      const btn=el.querySelector(".btn-submit-answer");
      if(btn&&!done) btn.onclick=()=>{const x=el.querySelector(`input[name="challenge-${docSnap.id}"]:checked`);if(!x)return showToast("اختر إجابة أولًا.");submitChallengeAnswer(docSnap.id,Number(x.value),btn,el);};
      list.appendChild(el);
    });
  });
  // 3. قائمة الأعضاء وطلبات الدردشة الخاصة
  if (unsubUsers) unsubUsers();
  unsubUsers = onSnapshot(collection(db, "public_profiles"), (snap) => {
    allUsersCache = [];
    profilesMap = {};
    snap.forEach((d) => {
      profilesMap[d.id] = d.data();
      if (currentUserData && d.id !== currentUserData.uid) {
        allUsersCache.push({ uid: d.id, ...d.data() });
      }
    });
    renderChatUsersList();
  });

  if (unsubMyChats) unsubMyChats();
  const qChats = query(collection(db, "private_chats"), where("participants", "array-contains", currentUserData.uid));
  unsubMyChats = onSnapshot(qChats, (snap) => {
    myChatsMap = {};
    snap.forEach((d) => {
      myChatsMap[d.id] = { id: d.id, ...d.data() };
    });
    renderChatUsersList();
  });
  startExtraFeeds();
}

// ==================== الجديد من وصل + المساعد + الدعم ====================
function addAiBubble(text, mine) {
  const el = document.createElement("div");
  el.className = `chat-bubble ${mine ? "mine" : ""}`;
  el.textContent = text;
  $("ai-messages").appendChild(el);
  $("ai-messages").scrollTop = $("ai-messages").scrollHeight;
  return el;
}

function startExtraFeeds() {
  // لوحة المتصدرين
  if (unsubLeaderboard) unsubLeaderboard();
  unsubLeaderboard = onSnapshot(
    query(collection(db, "public_profiles"), orderBy("totalPoints", "desc"), limit(20)),
    (snap) => {
      const list = $("leaderboard-list");
      if (snap.empty) {
        list.innerHTML = `<p class="hint">لا توجد نقاط بعد. كن أول المتصدرين!</p>`;
        return;
      }
      list.innerHTML = "";
      const medals = ["🥇", "🥈", "🥉"];
      let rank = 0;
      snap.forEach((d) => {
        rank++;
        const p = d.data();
        const el = document.createElement("div");
        el.className = `leader-row ${currentUserData && d.id === currentUserData.uid ? "is-me" : ""} ${rank <= 3 ? "rank-" + rank : ""}`;
        el.innerHTML = `
          <div class="leader-rank">${medals[rank - 1] || rank}</div>
          <div class="leader-person profile-link" data-uid="${escapeHtml(d.id)}">
            <strong>${escapeHtml(p.displayName || "عضو")}</strong>
            <small>@${escapeHtml(p.username || "")}</small>
          </div>
          <div class="leader-score"><strong>${Number(p.totalPoints) || 0}</strong><small>نقطة</small></div>`;
        list.appendChild(el);
      });
    },
    () => { $("leaderboard-list").textContent = "تعذر تحميل المتصدرين."; }
  );

  if (!$("ai-messages").children.length) addAiBubble("أهلاً! أنا مساعد وصل 🤖 اسألني أي سؤال.", false);

  if (unsubNews) unsubNews();
  const isAdmin = currentUserData.role === "admin";
  unsubNews = onSnapshot(query(collection(db, "announcements"), orderBy("createdAt", "desc"), limit(30)), (snap) => {
    const list = $("news-list");
    if (snap.empty) {
      list.innerHTML = `<div class="card"><p class="hint">لا يوجد جديد حتى الآن.</p></div>`;
      return;
    }
    list.innerHTML = "";
    snap.forEach((d) => {
      const n = d.data();
      const date = n.createdAt?.toDate ? n.createdAt.toDate().toLocaleDateString("ar-EG") : "";
      const el = document.createElement("div");
      el.className = "post-card news-card";
      el.innerHTML = `
        <div class="post-header">
          <span class="post-author">📢 ${escapeHtml(n.title)}</span>
          <span class="post-username">${escapeHtml(date)}</span>
        </div>
        <div class="post-body">${escapeHtml(n.body)}</div>
        ${isAdmin ? `<button class="btn-outline btn-del-news">حذف</button>` : ""}
      `;
      const del = el.querySelector(".btn-del-news");
      if (del) del.onclick = async () => {
        if (!confirm("حذف هذا الإعلان؟")) return;
        try { await deleteDoc(doc(db, "announcements", d.id)); } catch (err) { showToast("خطأ: " + err.message); }
      };
      list.appendChild(el);
    });
  });

  if (isAdmin) {
    unsubPendingCount = onSnapshot(query(collection(db, "join_requests"), where("status", "==", "pending")), (snap) => {
      $("btn-admin-panel").textContent = snap.size ? `لوحة الإدارة (${snap.size})` : "لوحة الإدارة";
    });
  }
}

$("form-news").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUserData || currentUserData.role !== "admin") return;
  try {
    await addDoc(collection(db, "announcements"), {
      title: $("news-title").value.trim(),
      body: $("news-body").value.trim(),
      authorName: currentUserData.displayName || "",
      createdAt: serverTimestamp()
    });
    $("form-news").reset();
    showToast("تم نشر الإعلان.");
  } catch (err) {
    showToast("خطأ: " + err.message);
  }
});

// المساعد الذكي (عبر Cloud Function)
$("form-ai").addEventListener("submit", async (e) => {
  e.preventDefault();
  const q = $("ai-input").value.trim();
  if (!q || !currentUserData) return;
  $("ai-input").value = "";
  addAiBubble(q, true);
  const pending = addAiBubble("...", false);
  const btn = $("btn-ai-send");
  btn.disabled = true;
  aiHistory.push({ role: "user", content: q });
  try {
    const res = await askAI({ messages: aiHistory.slice(-10) });
    pending.textContent = res.data.reply;
    aiHistory.push({ role: "assistant", content: res.data.reply });
  } catch (err) {
    aiHistory.pop();
    pending.textContent = err.code === "functions/resource-exhausted"
      ? "وصلت للحد اليومي من الأسئلة، جرّب غدًا."
      : "المساعد غير متاح الآن.";
  } finally {
    btn.disabled = false;
  }
});

// ==================== الملف الشخصي ====================
function cleanHandle(v) {
  v = String(v || "").trim().replace(/^https?:\/\/(www\.)?(instagram\.com|t\.me|telegram\.me)\//i, "").replace(/^@/, "").replace(/[/?#].*$/, "");
  return /^[A-Za-z0-9._]{1,40}$/.test(v) ? v : "";
}
function cleanPhone(v) {
  let d = String(v || "").replace(/\D/g, "");
  if (/^01\d{9}$/.test(d)) d = "20" + d.slice(1); // رقم مصري محلي -> دولي
  return d.length >= 8 && d.length <= 15 ? d : "";
}

function openProfileEdit() {
  if (!currentUserData) return;
  const p = profilesMap[currentUserData.uid] || {};
  $("profile-modal-title").textContent = "ملفي الشخصي";
  $("pf-bio").value = p.bio || "";
  $("pf-insta").value = cleanHandle(p.instagram);
  $("pf-wa").value = cleanPhone(p.whatsapp);
  $("pf-tele").value = cleanHandle(p.telegram);
  $("profile-edit").classList.remove("hidden");
  $("profile-view").classList.add("hidden");
  $("profile-modal").classList.remove("hidden");
}

function showProfile(uid) {
  if (!uid) return;
  if (currentUserData && uid === currentUserData.uid) return openProfileEdit();
  const p = profilesMap[uid];
  if (!p) return showToast("الملف غير متاح.");
  $("profile-modal-title").textContent = p.displayName || "عضو";
  $("pv-username").textContent = p.username ? "@" + p.username : "";
  $("pv-bio").textContent = p.bio || "";
  const box = $("pv-links");
  box.innerHTML = "";
  const ig = cleanHandle(p.instagram), tg = cleanHandle(p.telegram), wa = cleanPhone(p.whatsapp);
  [["📸 Instagram", ig && `https://instagram.com/${ig}`],
   ["💬 WhatsApp", wa && `https://wa.me/${wa}`],
   ["✈️ Telegram", tg && `https://t.me/${tg}`]].forEach(([label, href]) => {
    if (!href) return;
    const a = document.createElement("a");
    a.href = href; a.target = "_blank"; a.rel = "noopener noreferrer";
    a.className = "social-link"; a.textContent = label;
    box.appendChild(a);
  });
  if (!box.children.length) box.textContent = "لم يضف حسابات بعد.";
  $("profile-edit").classList.add("hidden");
  $("profile-view").classList.remove("hidden");
  $("profile-modal").classList.remove("hidden");
}

document.addEventListener("click", (e) => {
  const l = e.target.closest && e.target.closest(".profile-link");
  if (l) showProfile(l.dataset.uid);
});
$("btn-profile").addEventListener("click", openProfileEdit);
["btn-profile-close", "btn-profile-close2"].forEach((id) =>
  $(id).addEventListener("click", () => $("profile-modal").classList.add("hidden")));

$("btn-profile-save").addEventListener("click", async () => {
  if (!currentUserData) return;
  const rIg = $("pf-insta").value, rWa = $("pf-wa").value, rTg = $("pf-tele").value;
  const instagram = cleanHandle(rIg), telegram = cleanHandle(rTg), whatsapp = cleanPhone(rWa);
  if ((rIg.trim() && !instagram) || (rTg.trim() && !telegram) || (rWa.trim() && !whatsapp)) {
    return showToast("تأكد من الصيغة: اسم مستخدم بدون مسافات، ورقم واتساب بكود الدولة.");
  }
  try {
    await setDoc(doc(db, "public_profiles", currentUserData.uid), {
      uid: currentUserData.uid,
      displayName: currentUserData.displayName || "",
      username: currentUserData.username || "",
      bio: $("pf-bio").value.trim().slice(0, 160),
      instagram, whatsapp, telegram
    }, { merge: true });
    $("profile-modal").classList.add("hidden");
    showToast("تم حفظ ملفك الشخصي ✅");
  } catch (err) {
    showToast("تعذر الحفظ: " + err.message);
  }
});

// الدعم السريع
if (SUPPORT_LINK) {
  $("support-direct").href = SUPPORT_LINK;
  $("support-direct").classList.remove("hidden");
}
$("btn-support").addEventListener("click", () => $("support-modal").classList.remove("hidden"));
$("btn-support-close").addEventListener("click", () => $("support-modal").classList.add("hidden"));
$("btn-support-send").addEventListener("click", async () => {
  const message = $("support-text").value.trim();
  if (!message || !currentUserData) return showToast("اكتب رسالتك أولًا.");
  try {
    await addDoc(collection(db, "support_tickets"), {
      uid: currentUserData.uid,
      name: currentUserData.displayName || "",
      username: currentUserData.username || "",
      message: message.slice(0, 1000),
      status: "open",
      createdAt: serverTimestamp()
    });
    $("support-text").value = "";
    $("support-modal").classList.add("hidden");
    showToast("وصلت رسالتك للدعم، سنرد عليك قريبًا 🛟");
  } catch (err) {
    showToast("تعذر الإرسال: " + err.message);
  }
});

function getChatId(uidA, uidB) {
  return [uidA, uidB].sort().join("_");
}

function renderChatUsersList() {
  const list = $("chat-users-list");
  if (!allUsersCache.length) {
    list.innerHTML = `<p class="hint">لا يوجد أعضاء آخرون حاليًا.</p>`;
    return;
  }

  list.innerHTML = "";
  allUsersCache.forEach((u) => {
    const chatId = getChatId(currentUserData.uid, u.uid);
    const chat = myChatsMap[chatId];

    const el = document.createElement("div");
    el.className = "chat-user-item";

    let actionsHtml = "";
    if (!chat || chat.status === "rejected") {
      actionsHtml = `<button class="btn-chat-action btn-req">طلب دردشة ✉️</button>`;
    } else if (chat.status === "pending") {
      if (chat.requesterUid === currentUserData.uid) {
        actionsHtml = `<button class="btn-chat-action btn-pending-badge" disabled>⏳ بانتظار القبول</button>`;
      } else {
        actionsHtml = `
          <button class="btn-chat-action btn-open-chat btn-accept-req">قبول ✅</button>
          <button class="btn-chat-action btn-reject btn-reject-req" style="padding:6px 10px;">رفض</button>
        `;
      }
    } else if (chat.status === "accepted") {
      actionsHtml = `<button class="btn-chat-action btn-open-chat">فتح الشات 🔒</button>`;
    }

    el.innerHTML = `
      <div class="chat-user-info">
        <span class="chat-user-name profile-link" data-uid="${escapeHtml(u.uid)}">${escapeHtml(u.displayName || "عضو")}</span>
        <span class="chat-user-handle">@${escapeHtml(u.username || "")}</span>
      </div>
      <div class="chat-user-actions">${actionsHtml}</div>
    `;

    const reqBtn = el.querySelector(".btn-req");
    if (reqBtn) reqBtn.onclick = () => sendChatRequest(u.uid);

    const accBtn = el.querySelector(".btn-accept-req");
    if (accBtn) accBtn.onclick = () => acceptChatRequest(chatId);

    const rejBtn = el.querySelector(".btn-reject-req");
    if (rejBtn) rejBtn.onclick = () => rejectChatRequest(chatId);

    const openBtn = el.querySelector(".btn-open-chat:not(.btn-accept-req)");
    if (openBtn) openBtn.onclick = () => openPrivateChat(chatId, u, chat.secretKey);

    list.appendChild(el);
  });
}

async function sendChatRequest(targetUid) {
  const chatId = getChatId(currentUserData.uid, targetUid);
  try {
    await setDoc(doc(db, "private_chats", chatId), {
      participants: [currentUserData.uid, targetUid],
      requesterUid: currentUserData.uid,
      status: "pending",
      secretKey: generateRandomKeyBase64(),
      createdAt: serverTimestamp()
    });
    showToast("تم إرسال طلب الدردشة بنجاح!");
  } catch (err) {
    showToast("خطأ: " + err.message);
  }
}

async function acceptChatRequest(chatId) {
  try {
    await updateDoc(doc(db, "private_chats", chatId), { status: "accepted" });
    showToast("تم قبول الطلب! يمكنك الآن بدء الدردشة المشفرة 🔒");
  } catch (err) {
    showToast("خطأ: " + err.message);
  }
}

async function rejectChatRequest(chatId) {
  try {
    await updateDoc(doc(db, "private_chats", chatId), { status: "rejected" });
    showToast("تم رفض طلب الدردشة.");
  } catch (err) {
    showToast("خطأ: " + err.message);
  }
}

async function openPrivateChat(chatId, partner, secretKeyB64) {
  activeChatId = chatId;
  activeCryptoKey = await importAesKey(secretKeyB64);

  $("chat-partner-name").textContent = `${partner.displayName} (@${partner.username})`;
  $("chat-users-view").classList.add("hidden");
  $("chat-room-view").classList.remove("hidden");

  if (unsubRoomMsgs) unsubRoomMsgs();
  const box = $("chat-messages");
  box.innerHTML = "";
  const seen = new Set();
  const myKey = activeCryptoKey;
  let queue = Promise.resolve();
  // آخر 100 رسالة (ترتيب تنازلي ثم نعرضها من الأقدم للأحدث)
  const qMsgs = query(collection(db, "private_chats", chatId, "messages"), orderBy("createdAt", "desc"), limit(100));
  unsubRoomMsgs = onSnapshot(qMsgs, (snap) => {
    const added = snap.docChanges().filter((c) => c.type === "added").reverse();
    queue = queue.then(async () => {
      if (activeChatId !== chatId) return;
      if (snap.empty && !seen.size) {
        box.innerHTML = `<p class="hint chat-empty" style="text-align:center;">🔒 رسائلك محفوظة مشفرة. ابدأ الحديث!</p>`;
        return;
      }
      for (const ch of added) {
        if (seen.has(ch.doc.id)) continue;
        seen.add(ch.doc.id);
        const m = ch.doc.data();
        const dec = await decryptPayload(myKey, m.ciphertext, m.iv);
        if (activeChatId !== chatId) return;
        const empty = box.querySelector(".chat-empty");
        if (empty) empty.remove();
        const el = document.createElement("div");
        el.className = `chat-bubble ${m.senderUid === currentUserData.uid ? "mine" : ""}`;
        if (m.type === "audio") {
          const src = safeDataUrl(dec, "data:audio/");
          if (src) {
            const a = document.createElement("audio");
            a.controls = true;
            a.src = src;
            a.className = "chat-audio";
            el.appendChild(a);
          } else {
            el.textContent = "🔒 [رسالة صوتية غير صالحة]";
          }
        } else {
          const d = document.createElement("div");
          d.textContent = dec;
          el.appendChild(d);
        }
        box.appendChild(el);
      }
      box.scrollTop = box.scrollHeight;
    });
  });
}

$("btn-close-chat").addEventListener("click", () => {
  if (unsubRoomMsgs) unsubRoomMsgs();
  activeChatId = null;
  activeCryptoKey = null;
  $("chat-room-view").classList.add("hidden");
  $("chat-users-view").classList.remove("hidden");
});

// نشر منشور جديد (نص و/أو صورة)
$("form-post").addEventListener("submit", async (e) => {
  e.preventDefault();
  const content = $("post-content").value.trim();
  if (!content && !selectedPostImage) return showToast("اكتب شيئًا أو أضف صورة للنشر.");
  if (!currentUserData) return;

  const btn = $("btn-publish-post");
  btn.disabled = true;
  btn.textContent = "جاري النشر...";

  try {
    await addDoc(collection(db, "posts"), {
      authorUid: currentUserData.uid,
      authorName: currentUserData.displayName,
      authorUsername: currentUserData.username,
      content,
      imageUrl: selectedPostImage || null,
      likes: [],
      createdAt: serverTimestamp()
    });
    $("post-content").value = "";
    selectedPostImage = null;
    $("post-image-input").value = "";
    $("post-img-preview-box").classList.add("hidden");
  } catch (err) {
    showToast("فشل النشر: " + err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = "نشر";
  }
});

async function toggleLike(postId, isLiked) {
  if (!currentUserData) return;
  try {
    await updateDoc(doc(db, "posts", postId), {
      likes: isLiked ? arrayRemove(currentUserData.uid) : arrayUnion(currentUserData.uid)
    });
  } catch (err) {
    showToast("تعذر تسجيل الإعجاب: " + err.message);
  }
}

// إضافة تحدي جديد باختيارات (للأدمن)
$("form-challenge").addEventListener("submit", async (e) => {
  e.preventDefault(); if (!currentUserData || currentUserData.role !== "admin") return;
  const title=$("chal-title").value.trim(), description=$("chal-desc").value.trim();
  const options=[1,2,3,4].map(i=>$("chal-option-"+i).value.trim());
  const rawCorrect=$("chal-correct").value, correctAnswer=Number(rawCorrect), points=Number($("chal-points").value);
  if(!title||!description||options.some(x=>!x)) return showToast("أكمل السؤال والاختيارات الأربعة.");
  if(new Set(options.map(x=>x.toLowerCase())).size!==4) return showToast("يجب أن تكون الاختيارات مختلفة.");
  if(rawCorrect==="") return showToast("حدد الإجابة الصحيحة.");
  if(!Number.isInteger(points)||points<5||points>1000) return showToast("النقاط من 5 إلى 1000.");
  try {
    const cRef = doc(collection(db, "challenges")), batch = writeBatch(db);
    batch.set(cRef, { title, description, options, points, answeredBy: [], createdAt: serverTimestamp() });
    batch.set(doc(db, "challenge_keys", cRef.id), { correctAnswer });
    await batch.commit(); $("form-challenge").reset(); showToast("تم نشر التحدي بنجاح!"); }
  catch(err){ showToast("تعذر نشر التحدي: "+err.message); }
});
async function submitChallengeAnswer(chalId, selectedIndex, btn, card) {
  btn.disabled = true; btn.textContent = "جاري التحقق...";
  try {
    const { data: r } = await submitAnswerFn({ challengeId: chalId, selectedIndex });
    if (!r.correct) {
      btn.disabled = false; btn.textContent = "حاول مرة أخرى";
      card.classList.add("answer-wrong"); setTimeout(() => card.classList.remove("answer-wrong"), 700);
      return showToast(`إجابة غير صحيحة. المحاولة التالية بحد أقصى ${Math.round(r.nextRate * 100)}% من النقاط.`);
    }
    currentUserData.totalPoints = r.total;
    updateUserBanner();
    card.querySelectorAll("input").forEach((x) => (x.disabled = true));
    card.classList.add("answer-correct");
    btn.textContent = `✅ صحيحة، +${r.earned} نقطة`;
    showToast(`إجابة صحيحة! حصلت على ${r.earned} من أصل ${r.maxPoints} نقطة 🏆`);
  } catch (err) {
    if (err.code === "functions/already-exists") { btn.textContent = "✅ تم احتساب النقاط"; return showToast("تم احتساب هذا التحدي من قبل."); }
    btn.disabled = false; btn.textContent = "تأكيد الإجابة";
    showToast("تعذر احتساب الإجابة: " + (err.message || ""));
  }
}

// إرسال رسالة نصية مشفرة في الدردشة الخاصة
$("form-chat").addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = $("chat-input").value.trim();
  if (!text || !currentUserData || !activeChatId || !activeCryptoKey) return;
  $("chat-input").value = "";
  try {
    const encrypted = await encryptPayload(activeCryptoKey, text);
    await addDoc(collection(db, "private_chats", activeChatId, "messages"), {
      senderUid: currentUserData.uid,
      type: "text",
      ciphertext: encrypted.ciphertext,
      iv: encrypted.iv,
      createdAt: serverTimestamp()
    });
  } catch (err) {
    showToast("فشل الإرسال: " + err.message);
  }
});

// تسجيل وإرسال رسالة صوتية مشفرة في الدردشة الخاصة
$("btn-record-voice").addEventListener("click", async () => {
  if (!currentUserData || !activeChatId || !activeCryptoKey) return;
  const btn = $("btn-record-voice");
  const status = $("recording-status");

  if (!isRecording) {
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      mediaRecorder = new MediaRecorder(stream, { audioBitsPerSecond: 24000 });
      audioChunks = [];

      mediaRecorder.ondataavailable = (e) => {
        if (e.data.size > 0) audioChunks.push(e.data);
      };

      mediaRecorder.onstop = () => {
        stream.getTracks().forEach(track => track.stop());
        const audioBlob = new Blob(audioChunks, { type: mediaRecorder.mimeType || "audio/webm" });
        const reader = new FileReader();
        reader.onloadend = async () => {
          try {
            const encrypted = await encryptPayload(activeCryptoKey, reader.result);
            await addDoc(collection(db, "private_chats", activeChatId, "messages"), {
              senderUid: currentUserData.uid,
              type: "audio",
              ciphertext: encrypted.ciphertext,
              iv: encrypted.iv,
              createdAt: serverTimestamp()
            });
          } catch {
            showToast("فشل إرسال الصوت (حاول تقصير مدة التسجيل).");
          }
        };
        reader.readAsDataURL(audioBlob);
      };

      mediaRecorder.start();
      recordTimer = setTimeout(() => { if (isRecording) $("btn-record-voice").click(); }, 60000);
      isRecording = true;
      btn.classList.add("recording");
      btn.textContent = "⏹️";
      status.classList.remove("hidden");
    } catch {
      showToast("يرجى السماح بالوصول إلى الميكروفون من المتصفح.");
    }
  } else {
    clearTimeout(recordTimer);
    mediaRecorder.stop();
    isRecording = false;
    btn.classList.remove("recording");
    btn.textContent = "🎤";
    status.classList.add("hidden");
  }
});

// ==================== لوحة تحكم الإدارة ====================
function fmtTs(ts) {
  return ts?.toDate ? ts.toDate().toLocaleString("ar-EG") : "-";
}

function switchAdminTab(t) {
  document.querySelectorAll(".admin-tab").forEach((b) => b.classList.toggle("active", b.dataset.admin === t));
  $("requests-list").classList.toggle("hidden", t !== "pending");
  $("history-list").classList.toggle("hidden", t !== "history");
  $("support-list").classList.toggle("hidden", t !== "support");
  $("airefs-list")?.classList.toggle("hidden", t !== "airefs");
  $("qbank-list")?.classList.toggle("hidden", t !== "qbank");
  if (t === "pending") loadPendingRequests();
  if (t === "history") loadHistory();
  if (t === "support") loadSupport();
  if (t === "airefs") loadAiReferences();
  if (t === "qbank") loadQuestionBank();
}

$("btn-admin-panel").addEventListener("click", () => {
  showView("view-admin");
  switchAdminTab("pending");
});

async function loadHistory() {
  const list = $("history-list");
  list.innerHTML = `<p class="hint">جاري التحميل...</p>`;
  try {
    const snap = await getDocs(query(collection(db, "join_requests"), orderBy("createdAt", "desc"), limit(100)));
    if (snap.empty) { list.innerHTML = `<div class="card"><p class="hint">لا توجد طلبات بعد.</p></div>`; return; }
    list.innerHTML = "";
    const labels = { pending: "⏳ معلق", approved: "✅ مقبول", rejected: "❌ مرفوض" };
    snap.forEach((d) => {
      const r = d.data();
      const el = document.createElement("div");
      el.className = "request-card";
      el.innerHTML = `
        <h3>${escapeHtml(r.name)} (@${escapeHtml(r.requestedUsername)})</h3>
        <div class="request-meta">
          ${labels[r.status] || ""}<br>
          التقديم: ${escapeHtml(fmtTs(r.createdAt))}<br>
          ${r.reviewedAt ? `المراجعة: ${escapeHtml(fmtTs(r.reviewedAt))} بواسطة ${escapeHtml(r.reviewedBy || "-")}<br>` : ""}
          ${r.status === "approved" ? `الإيميل: ${r.emailStatus === "sent" ? "تم الإرسال تلقائيًا ✅" : "لم يُرسل تلقائيًا"}<br>` : ""}
          ${escapeHtml(r.email)}
        </div>`;
      list.appendChild(el);
    });
  } catch (err) {
    list.innerHTML = `<p class="hint">تعذر التحميل: ${escapeHtml(err.message)}</p>`;
  }
}

async function loadSupport() {
  const list = $("support-list");
  list.innerHTML = `<p class="hint">جاري التحميل...</p>`;
  try {
    const snap = await getDocs(query(collection(db, "support_tickets"), orderBy("createdAt", "desc"), limit(50)));
    if (snap.empty) { list.innerHTML = `<div class="card"><p class="hint">لا توجد رسائل دعم.</p></div>`; return; }
    list.innerHTML = "";
    snap.forEach((d) => {
      const t = d.data();
      const open = t.status === "open";
      const el = document.createElement("div");
      el.className = "request-card";
      el.innerHTML = `
        <h3>${escapeHtml(t.name)} (@${escapeHtml(t.username)}) ${open ? "🟡" : "🟢"}</h3>
        <div class="request-meta">${escapeHtml(fmtTs(t.createdAt))}<br>${escapeHtml(t.message)}</div>
        ${open ? `<div class="request-actions"><button class="btn-approve">تم الحل</button></div>` : ""}`;
      const b = el.querySelector(".btn-approve");
      if (b) b.onclick = async () => {
        try { await updateDoc(doc(db, "support_tickets", d.id), { status: "closed" }); loadSupport(); }
        catch (err) { showToast("خطأ: " + err.message); }
      };
      list.appendChild(el);
    });
  } catch (err) {
    list.innerHTML = `<p class="hint">تعذر التحميل: ${escapeHtml(err.message)}</p>`;
  }
}

// ==================== بنك الأسئلة (توقيت القاهرة) ====================
const CAIRO_TZ = "Africa/Cairo";
let qbEditingId = null;

function cairoParts(ms) {
  const o = {};
  new Intl.DateTimeFormat("en-US", { timeZone: CAIRO_TZ, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
    .formatToParts(new Date(ms)).forEach((p) => (o[p.type] = p.value));
  return o;
}
function cairoOffset(ms) {
  const o = cairoParts(ms);
  return Date.UTC(+o.year, +o.month - 1, +o.day, +o.hour, +o.minute, +o.second) - Math.floor(ms / 1000) * 1000;
}
// "2026-12-27T12:00" (بتوقيت القاهرة) -> Date مطلق
function cairoLocalToDate(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})$/.exec(str || "");
  if (!m) return null;
  const guess = Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5]);
  let ms = guess - cairoOffset(guess);
  ms = guess - cairoOffset(ms);
  return new Date(ms);
}
function dateToCairoLocal(d) {
  const o = cairoParts(d.getTime());
  return `${o.year}-${o.month}-${o.day}T${o.hour}:${o.minute}`;
}
function fmtCairo(ts) {
  return ts && ts.toDate ? ts.toDate().toLocaleString("ar-EG", { timeZone: CAIRO_TZ, dateStyle: "medium", timeStyle: "short" }) : "-";
}

function resetQbForm() {
  qbEditingId = null;
  $("form-qbank").reset();
  $("btn-qb-save").textContent = "جدولة السؤال";
  $("qb-form-title").textContent = "🏦 إضافة سؤال إلى بنك الأسئلة";
  $("btn-qb-cancel").classList.add("hidden");
}
$("btn-qb-cancel")?.addEventListener("click", resetQbForm);

$("form-qbank")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUserData || currentUserData.role !== "admin") return showToast("هذه العملية للإدارة فقط.");
  const title = $("qb-title").value.trim(), description = $("qb-desc").value.trim();
  const options = [0, 1, 2, 3].map((i) => $("qb-o" + i).value.trim());
  const correctAnswer = Number($("qb-correct").value), points = Number($("qb-points").value);
  const publishAt = cairoLocalToDate($("qb-publish").value);
  if (!title || !description || options.some((x) => !x)) return showToast("أكمل العنوان والسؤال والاختيارات الأربعة.");
  if (new Set(options.map((x) => x.toLowerCase())).size !== 4) return showToast("يجب أن تكون الاختيارات مختلفة.");
  if (![0, 1, 2, 3].includes(correctAnswer)) return showToast("حدد الإجابة الصحيحة.");
  if (!Number.isInteger(points) || points < 5 || points > 1000) return showToast("النقاط من 5 إلى 1000.");
  if (!publishAt) return showToast("حدد تاريخ ووقت النشر.");
  const btn = $("btn-qb-save");
  btn.disabled = true;
  try {
    const data = { title, description, options, correctAnswer, points, publishAt: Timestamp.fromDate(publishAt) };
    if (qbEditingId) {
      await updateDoc(doc(db, "question_bank", qbEditingId), data);
      showToast("تم حفظ التعديل ✅");
    } else {
      await addDoc(collection(db, "question_bank"), { ...data, status: "scheduled", createdAt: serverTimestamp(), createdBy: currentUserData.uid });
      showToast("تمت جدولة السؤال ⏳");
    }
    resetQbForm();
    loadQuestionBank();
  } catch (err) {
    showToast("تعذر الحفظ: " + err.message);
  } finally {
    btn.disabled = false;
  }
});

async function loadQuestionBank() {
  const list = $("qb-items");
  if (!list) return;
  list.innerHTML = `<p class="hint">جاري التحميل...</p>`;
  try {
    const snap = await getDocs(query(collection(db, "question_bank"), orderBy("publishAt", "desc"), limit(100)));
    if (snap.empty) { list.innerHTML = `<p class="hint">لا توجد أسئلة في البنك بعد.</p>`; return; }
    list.innerHTML = "";
    snap.forEach((d) => {
      const q = d.data(), scheduled = q.status === "scheduled";
      const el = document.createElement("div");
      el.className = "request-card";
      el.innerHTML = `
        <h3>${escapeHtml(q.title)}</h3>
        <div class="request-meta">
          ${escapeHtml(q.description)}<br>
          موعد النشر: ${escapeHtml(fmtCairo(q.publishAt))} (توقيت القاهرة)<br>
          النقاط: ${Number(q.points) || 0}<br>
          الحالة: ${scheduled ? "⏳ مجدول" : "✅ منشور"}${!scheduled && q.publishedAt ? `<br>نُشر: ${escapeHtml(fmtCairo(q.publishedAt))}` : ""}
        </div>
        ${scheduled ? `<div class="request-actions">
          <button class="btn-approve qb-now">نشر الآن</button>
          <button class="btn-outline qb-edit">تعديل</button>
          <button class="btn-reject qb-del">حذف من الجدولة</button>
        </div>` : ""}`;
      if (scheduled) {
        el.querySelector(".qb-now").onclick = async (ev) => {
          if (!confirm("نشر هذا السؤال الآن كتحدٍّ؟")) return;
          ev.currentTarget.disabled = true;
          try { await publishNowFn({ questionId: d.id }); showToast("تم نشر السؤال كتحدٍّ 🚀"); }
          catch (err) { showToast(err.code === "functions/failed-precondition" ? "هذا السؤال نُشر بالفعل." : "تعذر النشر: " + (err.message || "")); }
          loadQuestionBank();
        };
        el.querySelector(".qb-edit").onclick = () => {
          qbEditingId = d.id;
          $("qb-title").value = q.title || ""; $("qb-desc").value = q.description || "";
          (q.options || []).forEach((o, i) => { $("qb-o" + i).value = o; });
          $("qb-correct").value = String(q.correctAnswer); $("qb-points").value = q.points;
          if (q.publishAt && q.publishAt.toDate) $("qb-publish").value = dateToCairoLocal(q.publishAt.toDate());
          $("btn-qb-save").textContent = "حفظ التعديل";
          $("qb-form-title").textContent = "✏️ تعديل سؤال مجدول";
          $("btn-qb-cancel").classList.remove("hidden");
          $("form-qbank").scrollIntoView({ behavior: "smooth", block: "start" });
        };
        el.querySelector(".qb-del").onclick = async () => {
          if (!confirm("حذف هذا السؤال من الجدولة؟")) return;
          try { await deleteDoc(doc(db, "question_bank", d.id)); if (qbEditingId === d.id) resetQbForm(); loadQuestionBank(); }
          catch (err) { showToast("تعذر الحذف: " + err.message); }
        };
      }
      list.appendChild(el);
    });
  } catch (err) {
    list.innerHTML = `<p class="challenge-error">تعذر تحميل البنك: ${escapeHtml(err.message || "")}</p>`;
  }
}

$("btn-secure-old")?.addEventListener("click", async (e) => {
  if (!confirm("سيتم نقل إجابات التحديات القديمة لمكان خاص بالإدارة وتحديث بيانات المتصدرين. متابعة؟")) return;
  const b = e.currentTarget; b.disabled = true;
  try { const { data } = await secureOldFn(); showToast(`تم تأمين ${data.moved} تحدٍّ وتحديث ${data.synced} ملف ✅`); }
  catch (err) { showToast("تعذر التنفيذ: " + (err.message || "")); }
  finally { b.disabled = false; }
});

async function loadAiReferences() {
  const list = $("ai-references-items"); if (!list) return;
  list.innerHTML = `<p class="hint">جاري تحميل المراجع...</p>`;
  try {
    const snap = await getDocs(query(collection(db,"ai_references"), orderBy("createdAt","desc"), limit(50)));
    if (snap.empty) { list.innerHTML = `<p class="hint">لم ترفع أي مراجع بعد.</p>`; return; }
    list.innerHTML = "";
    snap.forEach((d)=>{
      const r=d.data(), el=document.createElement("div"); el.className="request-card ai-reference-card";
      const size = Number(r.size)||0;
      el.innerHTML=`<h3>📄 ${escapeHtml(r.title||r.fileName||"مرجع")}</h3><div class="request-meta">${escapeHtml(r.fileName||"")}<br>التصنيف: ${escapeHtml(r.category||"-")} • ${size.toLocaleString("ar-EG")} حرف<br>الحالة: ${r.text?"✅ جاهز للـ AI":"⚠️ بدون نص (لن يستخدمه AI)"}</div><div class="request-actions"><button class="btn-reject btn-delete-ai-ref">حذف</button></div>`;
      el.querySelector(".btn-delete-ai-ref").onclick=async()=>{if(!confirm("حذف هذا المرجع؟"))return;await deleteDoc(doc(db,"ai_references",d.id));loadAiReferences();};
      list.appendChild(el);
    });
  } catch(err) { list.innerHTML=`<p class="challenge-error">تعذر تحميل المراجع: ${escapeHtml(err.message||"")}</p>`; }
}

$("form-ai-reference")?.addEventListener("submit", async (e) => {
  e.preventDefault();
  const form = e.currentTarget;
  if (!currentUserData || currentUserData.role !== "admin") return showToast("هذه العملية للإدارة فقط.");
  const file = $("ai-ref-file").files[0];
  let text = $("ai-ref-text").value.trim();
  if (file) {
    if (!/\.(txt|md)$/i.test(file.name)) return showToast("المدعوم حاليًا: ملفات txt وmd. لملفات PDF أو Word انسخ النص والصقه في الخانة.");
    if (file.size > 300 * 1024) return showToast("الحد الأقصى للملف 300KB.");
    text = ((await file.text()).trim() + "\n" + text).trim();
  }
  if (!text) return showToast("ارفع ملفًا نصيًا أو الصق النص.");
  if (text.length > 100000) return showToast("النص طويل جدًا (الحد 100 ألف حرف). قسّمه إلى عدة مراجع.");
  const btn = $("btn-upload-ai-ref");
  btn.disabled = true; btn.textContent = "جاري الحفظ...";
  try {
    await addDoc(collection(db, "ai_references"), {
      title: $("ai-ref-title").value.trim(),
      category: $("ai-ref-category").value.trim(),
      fileName: file ? file.name : "نص ملصوق",
      size: text.length,
      text,
      status: "ready",
      uploadedBy: currentUserData.uid,
      createdAt: serverTimestamp()
    });
    form.reset();
    showToast("تم حفظ المرجع، وصل AI سيعتمد عليه ✅");
    loadAiReferences();
  } catch (err) {
    showToast("تعذر حفظ المرجع: " + err.message);
  } finally {
    btn.disabled = false; btn.textContent = "رفع المرجع";
  }
});

async function sendWelcomeEmail(r, tempPass) {
  if (!EMAILJS.serviceId || !EMAILJS.templateId || !EMAILJS.publicKey) return false;
  try {
    const res = await fetch("https://api.emailjs.com/api/v1.0/email/send", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        service_id: EMAILJS.serviceId,
        template_id: EMAILJS.templateId,
        user_id: EMAILJS.publicKey,
        template_params: {
          to_email: r.email, to_name: r.name, username: r.requestedUsername,
          temp_password: tempPass, app_name: "WASL | وصل"
        }
      })
    });
    if (!res.ok) {
      const t = await res.text();
      console.error("EmailJS error:", res.status, t);
      showToast(`تعذر الإرسال التلقائي (${res.status}): ${t.slice(0, 100)}`);
    }
    return res.ok;
  } catch (err) {
    console.error("EmailJS error:", err);
    showToast("تعذر الاتصال بـ EmailJS (قد يكون المتصفح يحجبه).");
    return false;
  }
}
$("btn-back-home").addEventListener("click", () => showView("view-home"));

async function loadPendingRequests() {
  const list = $("requests-list");
  list.innerHTML = `<p class="hint">جاري تحميل الطلبات...</p>`;
  const snap = await getDocs(query(collection(db, "join_requests"), where("status", "==", "pending")));
  if (snap.empty) {
    list.innerHTML = `<div class="card"><p class="hint">لا توجد طلبات معلقة حاليًا.</p></div>`;
    return;
  }
  list.innerHTML = "";
  snap.forEach((docSnap) => {
    const r = docSnap.data();
    const el = document.createElement("div");
    el.className = "request-card";
    el.innerHTML = `
      <h3>${escapeHtml(r.name)} (@${escapeHtml(r.requestedUsername)})</h3>
      <div class="request-meta">
        العمر: ${Number(r.age) || "-"} سنة • الإيميل: ${escapeHtml(r.email)}<br>
        انستجرام: ${escapeHtml(r.socialLinks?.instagram || "-")} • تليجرام: ${escapeHtml(r.socialLinks?.telegram || "-")}<br>
        الاهتمامات: ${escapeHtml(r.interests)}
      </div>
      <div class="request-actions">
        <button class="btn-approve">قبول وإنشاء حساب</button>
        <button class="btn-reject">رفض</button>
      </div>
    `;
    el.querySelector(".btn-approve").onclick = () => approveRequest(docSnap.id, r);
    el.querySelector(".btn-reject").onclick = () => rejectRequest(docSnap.id, r);
    list.appendChild(el);
  });
}

function showCredentialsModal(reqData, tempPass) {
  const oldModal = document.getElementById("cred-modal");
  if (oldModal) oldModal.remove();

  const messageText = `أهلاً ${reqData.name}،\nتم قبول طلبك في مجتمع WASL | وصل 🎉\n\nبيانات الدخول الخاصة بك:\nاسم المستخدم: ${reqData.requestedUsername}\nكلمة المرور المؤقتة: ${tempPass}\n\n(سيُطلب منك تغيير كلمة المرور عند أول تسجيل دخول).`;
  const subject = encodeURIComponent("تم قبولك في WASL | وصل");
  const gmailUrl = `https://mail.google.com/mail/?view=cm&fs=1&to=${encodeURIComponent(reqData.email)}&su=${subject}&body=${encodeURIComponent(messageText)}`;

  const modal = document.createElement("div");
  modal.id = "cred-modal";
  modal.style.cssText = `
    position: fixed; inset: 0; background: rgba(0,0,0,0.8);
    display: flex; align-items: center; justify-content: center;
    z-index: 9999; padding: 16px; direction: rtl;
  `;
  modal.innerHTML = `
    <div style="background:#1a1a1a; border:1px solid #d4af37; border-radius:14px; padding:22px; max-width:440px; width:100%; color:#fff;">
      <h3 style="margin:0 0 12px; color:#f5b800;">✅ تم قبول العضو بنجاح!</h3>
      <textarea readonly style="width:100%; height:150px; background:#111; color:#fff; border:1px solid #333; border-radius:8px; padding:10px; font-size:14px; resize:none;">${escapeHtml(messageText)}</textarea>
      <div style="display:flex; gap:10px; margin-top:14px;">
        <button id="btn-copy-cred" style="flex:1; background:#f5b800; color:#000; border:none; padding:10px; border-radius:8px; font-weight:bold; cursor:pointer;">نسخ الرسالة 📋</button>
        <a href="${gmailUrl}" target="_blank" style="flex:1; background:#ea4335; color:#fff; text-align:center; text-decoration:none; padding:10px; border-radius:8px; font-weight:bold;">فتح في Gmail ✉️</a>
      </div>
      <button id="btn-close-cred" style="width:100%; margin-top:10px; background:transparent; color:#aaa; border:1px solid #444; padding:9px; border-radius:8px; cursor:pointer;">إغلاق</button>
    </div>
  `;
  document.body.appendChild(modal);

  document.getElementById("btn-copy-cred").onclick = async () => {
    await navigator.clipboard.writeText(messageText);
    const btn = document.getElementById("btn-copy-cred");
    btn.textContent = "تم النسخ ✅";
    setTimeout(() => (btn.textContent = "نسخ الرسالة 📋"), 2000);
  };
  document.getElementById("btn-close-cred").onclick = () => modal.remove();
}

async function approveRequest(reqId, reqData) {
  if (!currentUserData || currentUserData.role !== "admin") return;
  const rnd = crypto.getRandomValues(new Uint32Array(1))[0] % 900000 + 100000;
  const tempPass = "WASL@" + rnd;
  let created = null;
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, reqData.email, tempPass);
    created = cred.user;
    const newUid = created.uid;

    const batch = writeBatch(db);
    batch.set(doc(db, "users", newUid), {
      uid: newUid,
      username: reqData.requestedUsername,
      displayName: reqData.name,
      email: reqData.email,
      role: "member",
      mustChangePassword: true,
      totalPoints: 0,
      weeklyPoints: 0,
      xp: 0,
      level: 1,
      isGoldVerified: false,
      createdAt: serverTimestamp()
    });
    batch.set(doc(db, "public_profiles", newUid), {
      uid: newUid, displayName: reqData.name, username: reqData.requestedUsername,
      instagram: cleanHandle(reqData.socialLinks?.instagram), telegram: cleanHandle(reqData.socialLinks?.telegram),
      totalPoints: 0, level: 1
    });
    batch.update(doc(db, "join_requests", reqId), { status: "approved", reviewedAt: serverTimestamp(), reviewedBy: currentUserData.displayName || "admin" });
    batch.update(doc(db, "usernames", reqData.requestedUsername), { status: "active" });
    await batch.commit();
    created = null;

    const sent = await sendWelcomeEmail(reqData, tempPass);
    if (sent) {
      showToast("تم قبول العضو وإرسال بيانات الدخول إلى بريده ✅");
      updateDoc(doc(db, "join_requests", reqId), { emailStatus: "sent" }).catch(() => {});
    } else {
      showCredentialsModal(reqData, tempPass);
    }
    loadPendingRequests();
  } catch (err) {
    if (created) await deleteUser(created).catch(() => {});
    showToast("فشل القبول: " + err.message);
  } finally {
    await signOut(secondaryAuth).catch(() => {});
  }
}

async function rejectRequest(reqId, reqData) {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, "join_requests", reqId), { status: "rejected", reviewedAt: serverTimestamp(), reviewedBy: currentUserData.displayName || "admin" });
    batch.update(doc(db, "usernames", reqData.requestedUsername), { status: "rejected" });
    await batch.commit();
    showToast("تم رفض الطلب.");
    loadPendingRequests();
  } catch (err) {
    showToast("خطأ: " + err.message);
  }
}
