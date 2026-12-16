import * as THREE from 'three';
import { buildWorld } from './world.js';
import { Player } from './player.js';
import { Ambience } from './audio.js';

const gate = document.getElementById('gate');
const gateCard = document.querySelector('.gate-card');
const enterVrBtn = document.getElementById('enter-vr');
const enterDesktopBtn = document.getElementById('enter-desktop');
const exitDesktopBtn = document.getElementById('exit-desktop');
const xrNote = document.getElementById('xr-note');
const desktopHud = document.getElementById('desktop-hud');
const hudStats = document.getElementById('hud-stats');
const fatal = document.getElementById('fatal');

const XR_SESSION_INIT = {
  optionalFeatures: ['local-floor', 'bounded-floor', 'hand-tracking'],
};

function showFatal(message) {
  fatal.textContent = message;
  fatal.hidden = false;
}

async function boot() {
  // Canvas textures use these fonts, so wait for them before building the world.
  try {
    await Promise.race([
      Promise.all([
        document.fonts.load('400 64px "Russo One"', 'ТЦ ГОРИЗОНТ ПОСЛЕ ЗАКРЫТИЯ'),
        document.fonts.load('400 28px "PT Mono"', 'ДВИЖЕНИЕ GRIP 0123'),
        document.fonts.load('700 28px "PT Mono"', 'ДВИЖЕНИЕ GRIP 0123'),
      ]),
      new Promise((r) => setTimeout(r, 2200)),
    ]);
  } catch (e) {
    /* fall back to system fonts */
  }

  const canvas = document.getElementById('scene');
  const renderer = new THREE.WebGLRenderer({
    canvas,
    antialias: true,
    powerPreference: 'high-performance',
  });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.setSize(window.innerWidth, window.innerHeight);
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.18;
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.xr.enabled = true;
  renderer.xr.setReferenceSpaceType('local-floor');

  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(72, window.innerWidth / window.innerHeight, 0.04, 90);
  scene.add(camera);

  const world = buildWorld(scene, renderer);
  const audio = new Ambience();
  const player = new Player({ scene, camera, renderer, world, audio });

  // Debug / test handle
  window.__afterHours = { THREE, renderer, scene, camera, world, player, audio };

  /* ----------------------------- menu / VR ----------------------------- */

  let inDesktop = false;

  function showGate(show) {
    gate.classList.toggle('hidden', !show);
    if (show) {
      gate.removeAttribute('aria-hidden');
    } else {
      gate.setAttribute('aria-hidden', 'true');
    }
  }

  async function refreshXrSupport() {
    if (!window.isSecureContext) {
      enterVrBtn.disabled = true;
      enterVrBtn.textContent = 'НУЖЕН HTTPS';
      xrNote.textContent = 'WebXR работает только по HTTPS. Открой игру по защищённой ссылке (например, через start-quest.bat) или посмотри демо на ПК.';
      return;
    }
    if (!navigator.xr) {
      enterVrBtn.disabled = true;
      enterVrBtn.textContent = 'WEBXR НЕДОСТУПЕН';
      xrNote.textContent = 'В этом браузере нет WebXR. Надень Meta Quest 3, открой ссылку в Meta Quest Browser и нажми «Войти в VR». Здесь можно осмотреться на ПК.';
      return;
    }
    try {
      const ok = await navigator.xr.isSessionSupported('immersive-vr');
      if (ok) {
        enterVrBtn.disabled = false;
        enterVrBtn.textContent = 'ВОЙТИ В VR';
        xrNote.textContent = 'Надень гарнитуру, встань на свободное место и нажми кнопку. Внутри: опусти руки и касайся ладонями пола, стен и предметов — кнопки не нужны.';
      } else {
        enterVrBtn.disabled = true;
        enterVrBtn.textContent = 'VR-ШЛЕМ НЕ НАЙДЕН';
        xrNote.textContent = 'Гарнитура не обнаружена. Надень Meta Quest 3, открой эту страницу в Meta Quest Browser и нажми «Войти в VR».';
      }
    } catch (e) {
      enterVrBtn.disabled = true;
      enterVrBtn.textContent = 'WEBXR НЕДОСТУПЕН';
      xrNote.textContent = 'Не удалось проверить WebXR: ' + (e.message || e);
    }
  }
  refreshXrSupport();

  function exitDesktopToGate() {
    if (!inDesktop) return;
    inDesktop = false;
    player.disableDesktop();
    audio.stop();
    desktopHud.classList.add('hidden');
    document.body.classList.remove('playing');
    gateCard.classList.remove('gate-card--compact');
    showGate(true);
  }

  enterVrBtn.addEventListener('click', async () => {
    if (!navigator.xr) return;
    enterVrBtn.disabled = true;
    const oldLabel = enterVrBtn.textContent;
    enterVrBtn.textContent = 'ЗАПУСК…';
    try {
      const session = await navigator.xr.requestSession('immersive-vr', XR_SESSION_INIT);
      renderer.xr.setReferenceSpaceType('local-floor');
      await renderer.xr.setSession(session);
      showGate(false);
      document.body.classList.add('playing');
      await audio.start();
      session.addEventListener('sessionend', () => {
        audio.stop();
        document.body.classList.remove('playing');
        showGate(true);
        gateCard.classList.remove('gate-card--compact');
        refreshXrSupport();
      });
    } catch (e) {
      enterVrBtn.disabled = false;
      enterVrBtn.textContent = oldLabel;
      xrNote.textContent = 'Не удалось запустить VR: ' + (e.message || e) + '. Проверь, что гарнитура надета и браузер разрешил WebXR.';
    }
  });

  enterDesktopBtn.addEventListener('click', async () => {
    inDesktop = true;
    gateCard.classList.add('gate-card--compact');
    showGate(false);
    desktopHud.classList.remove('hidden');
    document.body.classList.add('playing');
    await audio.start();
    player.enableDesktop();
  });

  exitDesktopBtn.addEventListener('click', (e) => {
    e.stopPropagation();
    exitDesktopToGate();
  });

  window.addEventListener('keydown', (e) => {
    if (e.code === 'Escape' && inDesktop && document.pointerLockElement !== canvas) {
      // Escape while pointer is locked only releases the mouse; pressing it
      // again (when already unlocked) returns to the menu.
      exitDesktopToGate();
    }
  });

  /* --------------------------- resize / resize -------------------------- */

  window.addEventListener('resize', () => {
    if (renderer.xr.isPresenting) return;
    camera.aspect = window.innerWidth / window.innerHeight;
    camera.updateProjectionMatrix();
    renderer.setSize(window.innerWidth, window.innerHeight);
  });

  /* ------------------------------- loop -------------------------------- */

  let hudTimer = 0;
  const clock = new THREE.Clock();

  renderer.setAnimationLoop(() => {
    const dt = Math.min(clock.getDelta(), 0.05);
    const time = clock.elapsedTime;

    world.update(dt, time);
    audio.update(dt);
    audio.setFlicker(world.flickerLevel);

    if (renderer.xr.isPresenting) {
      player._onFrame(dt);
    } else if (inDesktop) {
      player._onFrame(dt);
      hudTimer -= dt;
      if (hudTimer <= 0) {
        hudTimer = 0.15;
        const s = player.getState();
        hudStats.textContent = `x ${s.x.toFixed(1)}  z ${s.z.toFixed(1)}  ·  скорость ${s.speed.toFixed(1)} м/с`;
      }
    }

    renderer.render(scene, camera);
  });

  // Let the page settle before offering the buttons
  document.body.classList.add('ready');
}

boot().catch((err) => {
  console.error(err);
  document.getElementById('enter-vr').disabled = true;
  document.getElementById('enter-vr').textContent = 'ОШИБКА ЗАПУСКА';
  showFatal('Не удалось запустить сцену: ' + (err && err.message ? err.message : err));
});
