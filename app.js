import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js";
import {
  getAuth, signInWithEmailAndPassword, createUserWithEmailAndPassword,
  updatePassword, signOut, onAuthStateChanged
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js";
import {
  getFirestore, doc, getDoc, setDoc, addDoc, updateDoc,
  collection, query, where, getDocs, orderBy, limit,
  onSnapshot, serverTimestamp, arrayUnion, arrayRemove, increment
} from "https://www.gstatic.com/firebasejs/10.12.2/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyCihBRMM-m5htiKUb7eWWOvU8Za2meV3m4",
  authDomain: "wasl-app-d8383.firebaseapp.com",
  projectId: "wasl-app-d8383",
  storageBucket: "wasl-app-d8383.firebasestorage.app",
  messagingSenderId: "1011438958582",
  appId: "1:1011438958582:web:2d9b7114bc29ef717739d7",
  measurementId: "G-ZPF3KFZ951"
};

const app = initializeApp(firebaseConfig);
const auth = getAuth(app);
const db = getFirestore(app);

const secondaryApp = initializeApp(firebaseConfig, "Secondary");
const secondaryAuth = getAuth(secondaryApp);

const $ = (id) => document.getElementById(id);

let currentUserData = null;
let unsubPosts = null;
let unsubChallenges = null;
let unsubUsers = null;
let unsubMyChats = null;
let unsubRoomMsgs = null;

// متغيرات الدردشة الخاصة المشفرة
let allUsersCache = [];
let myChatsMap = {};
let activeChatId = null;
let activeCryptoKey = null;

// متغيرات الصورة والصوت
let selectedPostImage = null;
let mediaRecorder = null;
let audioChunks = [];
let isRecording = false;

function escapeHtml(str = "") {
  return str.replace(/[&<>"']/g, (m) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[m]));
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
    ciphertext: btoa(String.fromCharCode(...new Uint8Array(cipherBuf)))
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
    $("home-posts").classList.toggle("hidden", tab !== "posts");
    $("home-challenges").classList.toggle("hidden", tab !== "challenges");
    $("home-chat").classList.toggle("hidden", tab !== "chat");
  });
});

// حساب العمر
function calculateAge(dobStr) {
  const dob = new Date(dobStr);
  return Math.floor((Date.now() - dob.getTime()) / (1000 * 60 * 60 * 24 * 365.25));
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

  try {
    const userRef = doc(db, "usernames", username);
    if ((await getDoc(userRef)).exists()) return showToast("اسم المستخدم محجوز بالفعل.");

    const reqDoc = await addDoc(collection(db, "join_requests"), {
      name, dob, age: calculateAge(dob), email,
      socialLinks: { instagram: insta, telegram: tele },
      interests, requestedUsername: username,
      status: "pending", createdAt: serverTimestamp()
    });
    await setDoc(userRef, { email, requestId: reqDoc.id, status: "reserved" });

    $("form-join").reset();
    showToast("تم إرسال طلبك بنجاح! طلبك الآن قيد المراجعة.");
  } catch (err) {
    showToast("حدث خطأ: " + err.message);
  }
});

// متابعة حالة الطلب
$("btn-track").addEventListener("click", async () => {
  const val = $("track-input").value.trim().toLowerCase();
  if (!val) return;
  const resBox = $("track-result");
  resBox.classList.remove("hidden");
  resBox.textContent = "جاري البحث...";

  const field = val.includes("@") ? "email" : "requestedUsername";
  const snap = await getDocs(query(collection(db, "join_requests"), where(field, "==", val)));
  if (snap.empty) {
    resBox.innerHTML = "لم يتم العثور على طلب بهذه البيانات.";
    return;
  }
  const req = snap.docs[0].data();
  const statusMap = {
    pending: "⏳ طلبك قيد المراجعة",
    approved: "✅ تم قبول طلبك! راجع بريدك لبيانات الدخول.",
    rejected: "❌ نعتذر، لم يتم قبول الطلب حاليًا."
  };
  resBox.innerHTML = `<strong>${escapeHtml(req.name)}</strong><br>${statusMap[req.status]}`;
});

// تسجيل الدخول
$("form-login").addEventListener("submit", async (e) => {
  e.preventDefault();
  const username = $("login-username").value.trim().toLowerCase();
  const password = $("login-password").value;

  try {
    const uSnap = await getDoc(doc(db, "usernames", username));
    if (!uSnap.exists()) return showToast("اسم المستخدم غير موجود.");
    await signInWithEmailAndPassword(auth, uSnap.data().email, password);
  } catch (err) {
    showToast("خطأ: " + err.code);
  }
});

// مراقبة حالة المستخدم
onAuthStateChanged(auth, async (user) => {
  if (!user) {
    currentUserData = null;
    if (unsubPosts) unsubPosts();
    if (unsubChallenges) unsubChallenges();
    if (unsubUsers) unsubUsers();
    if (unsubMyChats) unsubMyChats();
    if (unsubRoomMsgs) unsubRoomMsgs();
    $("user-header-actions").classList.add("hidden");
    $("btn-admin-panel").classList.add("hidden");
    showView("view-auth");
    return;
  }

  const userDoc = await getDoc(doc(db, "users", user.uid));
  if (!userDoc.exists()) {
    showToast("تم الدخول لكن بيانات الحساب غير موجودة في users.");
    return;
  }
  currentUserData = { uid: user.uid, ...userDoc.data() };

  $("user-header-actions").classList.remove("hidden");
  $("btn-admin-panel").classList.toggle("hidden", currentUserData.role !== "admin");
  $("admin-add-challenge").classList.toggle("hidden", currentUserData.role !== "admin");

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
  $("welcome-stats").textContent = `المستوى ${currentUserData.level || 1} • ${currentUserData.totalPoints || 0} نقطة`;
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
            <span class="post-author">${escapeHtml(p.authorName)}</span>
            <span class="post-username">@${escapeHtml(p.authorUsername)}</span>
          </div>
        </div>
        ${p.content ? `<div class="post-body">${escapeHtml(p.content)}</div>` : ""}
        ${p.imageUrl ? `<img src="${p.imageUrl}" class="post-img" alt="صورة المنشور" />` : ""}
        <div class="post-actions">
          <button class="btn-like ${isLiked ? "liked" : ""}">❤️ ${likes.length}</button>
        </div>
      `;
      el.querySelector(".btn-like").onclick = () => toggleLike(docSnap.id, isLiked);
      list.appendChild(el);
    });
  });

  // 2. التحديات
  if (unsubChallenges) unsubChallenges();
  const qChal = query(collection(db, "challenges"), orderBy("createdAt", "desc"));
  unsubChallenges = onSnapshot(qChal, (snap) => {
    const list = $("challenges-list");
    if (snap.empty) {
      list.innerHTML = `<div class="card"><p class="hint">لا توجد تحديات حالية.</p></div>`;
      return;
    }
    list.innerHTML = "";
    snap.forEach((docSnap) => {
      const c = docSnap.data();
      const participants = c.participants || [];
      const joined = currentUserData && participants.includes(currentUserData.uid);
      const el = document.createElement("div");
      el.className = "challenge-card";
      el.innerHTML = `
        <div class="challenge-top">
          <h4>${escapeHtml(c.title)}</h4>
          <span class="challenge-points">+${c.points} نقطة</span>
        </div>
        <p class="challenge-desc">${escapeHtml(c.description)}</p>
        <button class="btn-primary btn-sm ${joined ? "btn-joined" : ""}" ${joined ? "disabled" : ""}>
          ${joined ? `✅ تم الاشتراك (${participants.length} مشارك)` : `المشاركة في التحدي (${participants.length} مشارك)`}
        </button>
      `;
      if (!joined) {
        el.querySelector("button").onclick = () => joinChallenge(docSnap.id, c.points);
      }
      list.appendChild(el);
    });
  });

  // 3. قائمة الأعضاء وطلبات الدردشة الخاصة
  if (unsubUsers) unsubUsers();
  unsubUsers = onSnapshot(collection(db, "users"), (snap) => {
    allUsersCache = [];
    snap.forEach((d) => {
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
}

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
        <span class="chat-user-name">${escapeHtml(u.displayName || "عضو")}</span>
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
  const qMsgs = query(collection(db, "private_chats", chatId, "messages"), orderBy("createdAt", "asc"), limit(100));
  unsubRoomMsgs = onSnapshot(qMsgs, async (snap) => {
    const box = $("chat-messages");
    if (snap.empty) {
      box.innerHTML = `<p class="hint" style="text-align:center;">🔒 هذه المحادثة مشفرة بينكما فقط. ابدأ الحديث!</p>`;
      return;
    }

    const rendered = [];
    for (const d of snap.docs) {
      const m = d.data();
      const decrypted = await decryptPayload(activeCryptoKey, m.ciphertext, m.iv);
      rendered.push({ ...m, decrypted });
    }

    box.innerHTML = "";
    rendered.forEach((m) => {
      const isMine = m.senderUid === currentUserData.uid;
      const el = document.createElement("div");
      el.className = `chat-bubble ${isMine ? "mine" : ""}`;
      el.innerHTML = m.type === "audio"
        ? `<audio controls src="${m.decrypted}" class="chat-audio"></audio>`
        : `<div>${escapeHtml(m.decrypted)}</div>`;
      box.appendChild(el);
    });
    box.scrollTop = box.scrollHeight;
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
  await updateDoc(doc(db, "posts", postId), {
    likes: isLiked ? arrayRemove(currentUserData.uid) : arrayUnion(currentUserData.uid)
  });
}

// إضافة تحدي جديد (للأدمن)
$("form-challenge").addEventListener("submit", async (e) => {
  e.preventDefault();
  if (!currentUserData || currentUserData.role !== "admin") return;
  const title = $("chal-title").value.trim();
  const description = $("chal-desc").value.trim();
  const points = Number($("chal-points").value);
  try {
    await addDoc(collection(db, "challenges"), {
      title, description, points,
      participants: [],
      createdAt: serverTimestamp()
    });
    $("form-challenge").reset();
    showToast("تم نشر التحدي بنجاح!");
  } catch (err) {
    showToast("خطأ: " + err.message);
  }
});

// المشاركة في تحدي وكسب النقاط
async function joinChallenge(chalId, points) {
  if (!currentUserData) return;
  try {
    await updateDoc(doc(db, "challenges", chalId), {
      participants: arrayUnion(currentUserData.uid)
    });
    await updateDoc(doc(db, "users", currentUserData.uid), {
      totalPoints: increment(points),
      weeklyPoints: increment(points)
    });
    currentUserData.totalPoints = (currentUserData.totalPoints || 0) + points;
    updateUserBanner();
    showToast(`عاش! كسبت +${points} نقطة 🏆`);
  } catch (err) {
    showToast("خطأ: " + err.message);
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
      isRecording = true;
      btn.classList.add("recording");
      btn.textContent = "⏹️";
      status.classList.remove("hidden");
    } catch {
      showToast("يرجى السماح بالوصول إلى الميكروفون من المتصفح.");
    }
  } else {
    mediaRecorder.stop();
    isRecording = false;
    btn.classList.remove("recording");
    btn.textContent = "🎤";
    status.classList.add("hidden");
  }
});

// ==================== لوحة تحكم الإدارة ====================
$("btn-admin-panel").addEventListener("click", () => {
  showView("view-admin");
  loadPendingRequests();
});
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
        العمر: ${r.age} سنة • الإيميل: ${escapeHtml(r.email)}<br>
        انستجرام: ${escapeHtml(r.socialLinks.instagram || "-")} • تليجرام: ${escapeHtml(r.socialLinks.telegram || "-")}<br>
        الاهتمامات: ${escapeHtml(r.interests)}
      </div>
      <div class="request-actions">
        <button class="btn-approve">قبول وإنشاء حساب</button>
        <button class="btn-reject">رفض</button>
      </div>
    `;
    el.querySelector(".btn-approve").onclick = () => approveRequest(docSnap.id, r);
    el.querySelector(".btn-reject").onclick = () => rejectRequest(docSnap.id);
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
      <textarea readonly style="width:100%; height:150px; background:#111; color:#fff; border:1px solid #333; border-radius:8px; padding:10px; font-size:14px; resize:none;">${messageText}</textarea>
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
  const tempPass = "WASL@" + Math.floor(100000 + Math.random() * 900000);
  try {
    const cred = await createUserWithEmailAndPassword(secondaryAuth, reqData.email, tempPass);
    const newUid = cred.user.uid;
    await signOut(secondaryAuth);

    await setDoc(doc(db, "users", newUid), {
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
    await updateDoc(doc(db, "join_requests", reqId), { status: "approved" });

    showCredentialsModal(reqData, tempPass);
    loadPendingRequests();
  } catch (err) {
    showToast("فشل القبول: " + err.message);
  }
}

async function rejectRequest(reqId) {
  await updateDoc(doc(db, "join_requests", reqId), { status: "rejected" });
  showToast("تم رفض الطلب.");
  loadPendingRequests();
}