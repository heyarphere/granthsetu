import { useEffect, useMemo, useRef, useState } from 'react';
import { AlertTriangle, ArrowRight, ChevronLeft, ChevronRight, X } from 'lucide-react';
import * as THREE from 'three';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import { SHELF_BOOKS, type ShelfBook } from '../lib/shelfBooks.ts';

interface Bookshelf3DProps {
  isDark: boolean;
  onSelectQuery: (query: string) => void;
}

interface SpineSpec {
  title: string;
  author: string;
  language: string;
  filterGroup: string;
  query: string;
  color: string;
  accent: string;
  height: number;
  width: number;
  depth: number;
  tilt?: number;
  isAdult?: boolean;
  contentWarning?: string;
}

const BOOKS_PER_SHELF = 10;
const BOOKS_PER_PAGE = BOOKS_PER_SHELF * 2;

const FALLBACK_HEIGHTS = [1.38, 1.24, 1.44, 1.18, 1.48, 1.36, 1.26, 1.34, 1.22];
const FALLBACK_WIDTHS = [0.25, 0.22, 0.26, 0.21, 0.28, 0.24, 0.23, 0.25, 0.22];

function toSpineSpec(book: ShelfBook, idx: number): SpineSpec {
  return {
    title: book.title,
    author: book.author,
    language: book.language,
    filterGroup: book.filterGroup,
    query: book.query || `${book.title} ${book.author}`,
    color: book.spineColor,
    accent: book.accentColor || '#E8CC8C',
    height: book.height ?? FALLBACK_HEIGHTS[idx % FALLBACK_HEIGHTS.length],
    width: book.width ?? FALLBACK_WIDTHS[idx % FALLBACK_WIDTHS.length],
    depth: book.depth ?? 0.86,
    tilt: book.tilt,
    isAdult: book.isAdult,
    contentWarning: book.contentWarning,
  };
}

const ORDERED_BOOKS: SpineSpec[] = SHELF_BOOKS.map(toSpineSpec);

// Shared math scratch vectors (zero allocation inside render tick)
const _pointerNdc = new THREE.Vector2();

function createWoodTexture(isDark: boolean, maxAnisotropy: number): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 512;
  canvas.height = 512;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = isDark ? '#32261E' : '#6A4D38';
    ctx.fillRect(0, 0, 512, 512);
    for (let i = 0; i < 180; i++) {
      const y = (i / 180) * 512;
      const alpha = 0.04 + Math.random() * 0.08;
      ctx.fillStyle = i % 2 === 0 ? `rgba(20,12,6,${alpha})` : `rgba(185,140,95,${alpha * 0.7})`;
      ctx.fillRect(0, y, 512, 1 + Math.random() * 3);
    }
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

function createSpineTexture(
  title: string,
  baseHex: string,
  accentHex: string,
  maxAnisotropy: number,
  isAdult?: boolean,
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = 256;
  canvas.height = 1024;
  const ctx = canvas.getContext('2d');
  if (ctx) {
    ctx.fillStyle = baseHex;
    ctx.fillRect(0, 0, 256, 1024);

    // Subtle woven cloth texture
    for (let y = 0; y < 1024; y += 6) {
      ctx.fillStyle = y % 12 === 0 ? 'rgba(255,255,255,0.025)' : 'rgba(0,0,0,0.04)';
      ctx.fillRect(0, y, 256, 3);
    }

    // Gold foil bands near top & bottom
    ctx.fillStyle = accentHex;
    ctx.fillRect(0, 86, 256, 10);
    ctx.fillRect(0, 108, 256, 4);
    ctx.fillRect(0, 914, 256, 4);
    ctx.fillRect(0, 932, 256, 10);

    // Subtle spine vignette edges
    const edgeGrad = ctx.createLinearGradient(0, 0, 256, 0);
    edgeGrad.addColorStop(0, 'rgba(0,0,0,0.34)');
    edgeGrad.addColorStop(0.14, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(0.86, 'rgba(0,0,0,0)');
    edgeGrad.addColorStop(1, 'rgba(0,0,0,0.34)');
    ctx.fillStyle = edgeGrad;
    ctx.fillRect(0, 0, 256, 1024);

    // Crisp 18+ stamp near bottom foil band for dark romance books
    if (isAdult) {
      ctx.fillStyle = accentHex;
      ctx.font = '700 42px sans-serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText('18+', 128, 868);
    }

    // Full spine title auto-fitted so long titles stay readable with no "..."
    ctx.save();
    ctx.translate(128, isAdult ? 470 : 512);
    ctx.rotate(-Math.PI / 2);
    ctx.fillStyle = accentHex;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const maxTitlePx = isAdult ? 690 : 760;
    let fontSize = 48;
    ctx.font = `600 ${fontSize}px Georgia, "Noto Sans Devanagari", serif`;
    while (fontSize > 28 && ctx.measureText(title).width > maxTitlePx) {
      fontSize -= 2;
      ctx.font = `600 ${fontSize}px Georgia, "Noto Sans Devanagari", serif`;
    }
    ctx.fillText(title, 0, 0);
    ctx.restore();
  }
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.anisotropy = maxAnisotropy;
  return texture;
}

interface InteractiveBook {
  group: THREE.Group;
  hitMesh: THREE.Mesh;
  baseZ: number;
  currentZ: number;
  targetZ: number;
  spec: SpineSpec;
}

export function Bookshelf3D({ isDark, onSelectQuery }: Bookshelf3DProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const onSelectQueryRef = useRef(onSelectQuery);
  onSelectQueryRef.current = onSelectQuery;

  const totalBooks = ORDERED_BOOKS.length;
  const totalPages = Math.ceil(totalBooks / BOOKS_PER_PAGE);

  const [page, setPage] = useState(0);
  const [hoveredBookInfo, setHoveredBookInfo] = useState<SpineSpec | null>(null);
  const [adultWarningBook, setAdultWarningBook] = useState<SpineSpec | null>(null);
  const [webglFallback, setWebglFallback] = useState(false);

  const pageBooks = useMemo(() => {
    const start = page * BOOKS_PER_PAGE;
    const slice = ORDERED_BOOKS.slice(start, start + BOOKS_PER_PAGE);
    const splitAt = Math.ceil(slice.length / 2);
    return {
      upper: slice.slice(0, splitAt),
      lower: slice.slice(splitAt),
      startNumber: start + 1,
      endNumber: start + slice.length,
    };
  }, [page]);

  const sceneRef = useRef<{
    scene: THREE.Scene;
    woodMat: THREE.MeshStandardMaterial;
    bgColor: THREE.Color;
    requestRender?: () => void;
    loadBooksPage?: (upper: SpineSpec[], lower: SpineSpec[]) => void;
  } | null>(null);

  useEffect(() => {
    const entry = sceneRef.current;
    if (!entry) return;
    const bgHex = isDark ? 0x161411 : 0xefece5;
    entry.bgColor.setHex(bgHex);
    entry.scene.background = entry.bgColor;
    if (entry.scene.fog) {
      entry.scene.fog.color.setHex(bgHex);
    }
    entry.woodMat.color.setHex(isDark ? 0x8d6e56 : 0xb28765);
    entry.requestRender?.();
  }, [isDark]);

  // Swap books on the 3D shelf without tearing down the WebGL renderer
  useEffect(() => {
    setHoveredBookInfo(null);
    setAdultWarningBook(null);
    sceneRef.current?.loadBooksPage?.(pageBooks.upper, pageBooks.lower);
  }, [pageBooks]);

  useEffect(() => {
    const container = containerRef.current;
    if (!container) return;

    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let isSoftwareGl = false;
    try {
      const probeCanvas = document.createElement('canvas');
      const gl = probeCanvas.getContext('webgl2') || probeCanvas.getContext('webgl');
      if (!gl) {
        setWebglFallback(true);
        return;
      }
      const ext = gl.getExtension('WEBGL_debug_renderer_info');
      const param = ext ? ext.UNMASKED_RENDERER_WEBGL : gl.RENDERER;
      const gpu = String(gl.getParameter(param));
      gl.getExtension('WEBGL_lose_context')?.loseContext();
      isSoftwareGl = /SwiftShader|llvmpipe|softpipe|Software|Basic Render/i.test(gpu);
    } catch {
      setWebglFallback(true);
      return;
    }

    const width = container.clientWidth || 520;
    const height = container.clientHeight || 420;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({
        antialias: !isSoftwareGl,
        powerPreference: 'high-performance',
      });
    } catch {
      setWebglFallback(true);
      return;
    }

    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.08;
    renderer.setPixelRatio(isSoftwareGl ? 1 : Math.min(window.devicePixelRatio, 2));
    renderer.setSize(width, height);
    renderer.shadowMap.enabled = !isSoftwareGl;
    renderer.shadowMap.type = THREE.PCFSoftShadowMap;

    const canvas = renderer.domElement;
    canvas.style.width = '100%';
    canvas.style.height = '100%';
    canvas.style.display = 'block';
    canvas.setAttribute('role', 'img');
    canvas.setAttribute(
      'aria-label',
      `Interactive 3D wooden bookshelf with ${totalBooks} books. Use arrows to browse all pages or click a spine to search.`,
    );
    container.innerHTML = '';
    container.appendChild(canvas);

    const handleContextLost = (e: Event) => {
      e.preventDefault();
      setWebglFallback(true);
    };
    canvas.addEventListener('webglcontextlost', handleContextLost);

    const scene = new THREE.Scene();
    const bgHex = isDark ? 0x161411 : 0xefece5;
    const bgColor = new THREE.Color(bgHex);
    scene.background = bgColor;
    scene.fog = new THREE.FogExp2(bgHex, 0.045);

    const pmremGenerator = new THREE.PMREMGenerator(renderer);
    const envTarget = pmremGenerator.fromScene(new RoomEnvironment(), 0.04);
    scene.environment = envTarget.texture;
    pmremGenerator.dispose();

    const camera = new THREE.PerspectiveCamera(34, width / height, 0.1, 40);
    camera.position.set(0.35, 0.35, 6.45);
    camera.lookAt(0, 0, 0);

    const hemi = new THREE.HemisphereLight(0xd9e3f5, 0x5c422c, 0.9);
    scene.add(hemi);

    const keyLight = new THREE.DirectionalLight(0xffe6c4, 1.85);
    keyLight.position.set(4.5, 5.2, 5.8);
    keyLight.castShadow = !isSoftwareGl;
    keyLight.shadow.mapSize.set(1024, 1024);
    keyLight.shadow.camera.left = -4;
    keyLight.shadow.camera.right = 4;
    keyLight.shadow.camera.top = 3.5;
    keyLight.shadow.camera.bottom = -3.5;
    keyLight.shadow.bias = -0.0005;
    keyLight.shadow.normalBias = 0.02;
    scene.add(keyLight);

    const rimLight = new THREE.DirectionalLight(0xaec5ef, 0.65);
    rimLight.position.set(-4.2, 2.5, -2.5);
    scene.add(rimLight);

    const maxAnisotropy = renderer.capabilities.getMaxAnisotropy();
    const woodTexture = createWoodTexture(isDark, maxAnisotropy);
    const woodMat = new THREE.MeshStandardMaterial({
      map: woodTexture,
      color: isDark ? 0x8d6e56 : 0xb28765,
      roughness: 0.68,
      metalness: 0.04,
    });
    const brassMat = new THREE.MeshPhysicalMaterial({
      color: 0xc9a054,
      metalness: 0.92,
      roughness: 0.24,
      clearcoat: 0.35,
    });
    const pageMat = new THREE.MeshStandardMaterial({
      color: 0xeae3d2,
      roughness: 0.9,
      metalness: 0.0,
    });

    const shelfRoot = new THREE.Group();
    scene.add(shelfRoot);

    const cabinetGeos: THREE.BufferGeometry[] = [];
    const cabinetMats: THREE.Material[] = [woodMat, brassMat, pageMat];
    const cabinetTexs: THREE.Texture[] = [woodTexture];

    const addBox = (
      w: number,
      h: number,
      d: number,
      mat: THREE.Material,
      x: number,
      y: number,
      z: number,
      parent: THREE.Object3D = shelfRoot,
      receiveShadow = true,
      castShadow = true,
    ) => {
      const geo = new THREE.BoxGeometry(w, h, d);
      cabinetGeos.push(geo);
      const mesh = new THREE.Mesh(geo, mat);
      mesh.position.set(x, y, z);
      mesh.receiveShadow = receiveShadow;
      mesh.castShadow = castShadow;
      parent.add(mesh);
      return mesh;
    };

    const cabinetWidth = 3.92;
    const cabinetHeight = 3.74;
    const cabinetDepth = 1.18;

    addBox(cabinetWidth - 0.14, cabinetHeight - 0.14, 0.08, woodMat, 0, 0, -cabinetDepth / 2 + 0.04);
    addBox(0.16, cabinetHeight, cabinetDepth, woodMat, -cabinetWidth / 2 + 0.08, 0, 0);
    addBox(0.16, cabinetHeight, cabinetDepth, woodMat, cabinetWidth / 2 - 0.08, 0, 0);
    addBox(cabinetWidth + 0.16, 0.18, cabinetDepth + 0.12, woodMat, 0, cabinetHeight / 2 - 0.06, 0.04);
    addBox(cabinetWidth + 0.12, 0.18, cabinetDepth + 0.08, woodMat, 0, -cabinetHeight / 2 + 0.06, 0.02);

    const upperShelfY = 0.08;
    const lowerShelfY = -1.66;
    addBox(cabinetWidth - 0.16, 0.12, cabinetDepth - 0.04, woodMat, 0, upperShelfY, 0.02);
    addBox(cabinetWidth - 0.16, 0.12, cabinetDepth - 0.04, woodMat, 0, lowerShelfY, 0.02);

    addBox(cabinetWidth - 0.24, 0.026, 0.03, brassMat, 0, upperShelfY + 0.015, cabinetDepth / 2 + 0.01, shelfRoot, false, false);
    addBox(cabinetWidth - 0.24, 0.026, 0.03, brassMat, 0, lowerShelfY + 0.015, cabinetDepth / 2 + 0.01, shelfRoot, false, false);
    addBox(cabinetWidth - 0.24, 0.026, 0.03, brassMat, 0, cabinetHeight / 2 - 0.04, cabinetDepth / 2 + 0.105, shelfRoot, false, false);

    // Dynamic books container swapped smoothly when user clicks Prev/Next
    const booksContainer = new THREE.Group();
    shelfRoot.add(booksContainer);

    let bookGeos: THREE.BufferGeometry[] = [];
    let bookMats: THREE.Material[] = [];
    let bookTexs: THREE.Texture[] = [];
    let interactiveBooks: InteractiveBook[] = [];
    let hitTargets: THREE.Mesh[] = [];
    let hoveredBook: InteractiveBook | null = null;

    const clearDynamicBooks = () => {
      hoveredBook = null;
      while (booksContainer.children.length > 0) {
        booksContainer.remove(booksContainer.children[0]);
      }
      bookGeos.forEach((g) => g.dispose());
      bookMats.forEach((m) => m.dispose());
      bookTexs.forEach((t) => t.dispose());
      bookGeos = [];
      bookMats = [];
      bookTexs = [];
      interactiveBooks = [];
      hitTargets = [];
    };

    const populateShelf = (specs: SpineSpec[], shelfSurfaceY: number) => {
      if (specs.length === 0) return;
      const gap = 0.042;
      const totalRowWidth =
        specs.reduce((sum, spec) => sum + spec.width, 0) + (specs.length - 1) * gap;
      const startX = -totalRowWidth / 2;
      let cursorX = startX;

      specs.forEach((spec) => {
        const bookGroup = new THREE.Group();
        const centerX = cursorX + spec.width / 2;
        const baseZ = 0.02 + Math.sin(cursorX * 7.1) * 0.04;

        bookGroup.position.set(centerX, shelfSurfaceY, baseZ);
        if (spec.tilt) {
          bookGroup.rotation.z = spec.tilt;
        }

        const spineTex = createSpineTexture(
          spec.title,
          spec.color,
          spec.accent,
          maxAnisotropy,
          spec.isAdult,
        );
        bookTexs.push(spineTex);

        const coverMat = new THREE.MeshStandardMaterial({
          color: spec.color,
          roughness: 0.72,
          metalness: 0.05,
        });
        const spineMat = new THREE.MeshStandardMaterial({
          map: spineTex,
          roughness: 0.58,
          metalness: 0.12,
        });
        bookMats.push(coverMat, spineMat);

        const bodyGeo = new THREE.BoxGeometry(spec.width, spec.height, spec.depth);
        bookGeos.push(bodyGeo);
        const bookMesh = new THREE.Mesh(bodyGeo, [
          coverMat,
          coverMat,
          pageMat,
          pageMat,
          spineMat,
          coverMat,
        ]);
        bookMesh.position.y = spec.height / 2;
        bookMesh.castShadow = !isSoftwareGl;
        bookMesh.receiveShadow = true;
        bookMesh.userData = { spec };
        bookGroup.add(bookMesh);

        const pageInsetGeo = new THREE.BoxGeometry(spec.width * 0.78, 0.015, spec.depth * 0.92);
        bookGeos.push(pageInsetGeo);
        const pageCap = new THREE.Mesh(pageInsetGeo, pageMat);
        pageCap.position.set(0, spec.height + 0.004, -0.02);
        bookGroup.add(pageCap);

        booksContainer.add(bookGroup);
        interactiveBooks.push({
          group: bookGroup,
          hitMesh: bookMesh,
          baseZ,
          currentZ: baseZ,
          targetZ: baseZ,
          spec,
        });
        hitTargets.push(bookMesh);

        cursorX += spec.width + gap;
      });

      // Snug brass bookends framing the centered row evenly
      const bookendGeo = new THREE.BoxGeometry(0.055, 0.34, 0.36);
      bookGeos.push(bookendGeo);
      const leftEnd = new THREE.Mesh(bookendGeo, brassMat);
      leftEnd.position.set(startX - 0.055, shelfSurfaceY + 0.17, 0.22);
      const rightEnd = new THREE.Mesh(bookendGeo, brassMat);
      rightEnd.position.set(startX + totalRowWidth + 0.055, shelfSurfaceY + 0.17, 0.22);
      booksContainer.add(leftEnd, rightEnd);
    };

    const shadowCanvas = document.createElement('canvas');
    shadowCanvas.width = 256;
    shadowCanvas.height = 128;
    const sCtx = shadowCanvas.getContext('2d');
    if (sCtx) {
      const grad = sCtx.createRadialGradient(128, 64, 12, 128, 64, 118);
      grad.addColorStop(0, 'rgba(0,0,0,0.34)');
      grad.addColorStop(1, 'rgba(0,0,0,0)');
      sCtx.fillStyle = grad;
      sCtx.fillRect(0, 0, 256, 128);
    }
    const shadowTex = new THREE.CanvasTexture(shadowCanvas);
    cabinetTexs.push(shadowTex);
    const shadowMat = new THREE.MeshBasicMaterial({
      map: shadowTex,
      transparent: true,
      depthWrite: false,
      opacity: isDark ? 0.55 : 0.35,
    });
    cabinetMats.push(shadowMat);
    const shadowGeo = new THREE.PlaneGeometry(5.6, 2.2);
    cabinetGeos.push(shadowGeo);
    const shadowPlane = new THREE.Mesh(shadowGeo, shadowMat);
    shadowPlane.rotation.x = -Math.PI / 2;
    shadowPlane.position.y = -cabinetHeight / 2 - 0.04;
    scene.add(shadowPlane);

    let targetRotY = -0.22;
    let targetRotX = 0.04;
    let currentRotY = targetRotY;
    let currentRotX = targetRotX;
    shelfRoot.rotation.set(currentRotX, currentRotY, 0);

    const raycaster = new THREE.Raycaster();

    let frameId = 0;
    let disposed = false;
    let lastTime = performance.now();
    let renderBusy = false;
    let renderDirty = false;

    const stepAnimations = (dt: number): boolean => {
      let moving = false;
      const dampLambda = prefersReducedMotion ? 100 : 7.5;

      const nextY = THREE.MathUtils.damp(currentRotY, targetRotY, dampLambda, dt);
      const nextX = THREE.MathUtils.damp(currentRotX, targetRotX, dampLambda, dt);
      if (Math.abs(nextY - currentRotY) > 0.0005 || Math.abs(nextX - currentRotX) > 0.0005) {
        moving = true;
      }
      currentRotY = nextY;
      currentRotX = nextX;
      shelfRoot.rotation.set(currentRotX, currentRotY, 0);

      for (const b of interactiveBooks) {
        const nz = THREE.MathUtils.damp(b.currentZ, b.targetZ, 10, dt);
        if (Math.abs(nz - b.currentZ) > 0.0008) {
          moving = true;
        }
        b.currentZ = nz;
        b.group.position.z = b.currentZ;
      }
      return moving;
    };

    const afterDraw = (cb: () => void) => {
      const gl = renderer.getContext() as WebGL2RenderingContext;
      if (typeof gl.fenceSync !== 'function') {
        frameId = window.setTimeout(cb, 80);
        return;
      }
      const sync = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      gl.flush();
      const poll = () => {
        if (disposed) {
          if (sync) gl.deleteSync(sync);
          return;
        }
        const status = sync && gl.getSyncParameter(sync, gl.SYNC_STATUS);
        if (status === gl.UNSIGNALED) {
          frameId = window.setTimeout(poll, 5);
        } else {
          if (sync) gl.deleteSync(sync);
          frameId = window.setTimeout(cb, 80);
        }
      };
      frameId = window.setTimeout(poll, 5);
    };

    const requestRender = () => {
      if (disposed) return;
      if (renderBusy) {
        renderDirty = true;
        return;
      }
      renderBusy = true;
      frameId = requestAnimationFrame((now) => {
        if (disposed) return;
        const dt = Math.min((now - lastTime) / 1000, 0.05);
        lastTime = now;
        renderDirty = false;
        const stillMoving = stepAnimations(dt);
        renderer.render(scene, camera);

        const done = () => {
          renderBusy = false;
          if (!disposed && (renderDirty || stillMoving)) {
            requestRender();
          }
        };
        if (isSoftwareGl) afterDraw(done);
        else done();
      });
    };

    const loadBooksPage = (upper: SpineSpec[], lower: SpineSpec[]) => {
      clearDynamicBooks();
      populateShelf(upper, upperShelfY + 0.06);
      populateShelf(lower, lowerShelfY + 0.06);
      requestRender();
    };

    sceneRef.current = { scene, woodMat, bgColor, requestRender, loadBooksPage };

    // Load initial page of books
    loadBooksPage(pageBooks.upper, pageBooks.lower);

    if (!isSoftwareGl && typeof renderer.compile === 'function') {
      renderer.compile(scene, camera);
    }
    requestRender();

    let lastRaycast = 0;
    const handlePointerMove = (e: PointerEvent) => {
      const rect = canvas.getBoundingClientRect();
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;

      if (!prefersReducedMotion) {
        targetRotY = -0.22 + _pointerNdc.x * 0.14;
        targetRotX = 0.04 - _pointerNdc.y * 0.08;
      }

      const now = performance.now();
      if (now - lastRaycast > 40) {
        lastRaycast = now;
        raycaster.setFromCamera(_pointerNdc, camera);
        const hits = raycaster.intersectObjects(hitTargets, false);
        const nextHover =
          hits.length > 0
            ? interactiveBooks.find((b) => b.hitMesh === hits[0].object) ?? null
            : null;

        if (nextHover !== hoveredBook) {
          if (hoveredBook) hoveredBook.targetZ = hoveredBook.baseZ;
          hoveredBook = nextHover;
          if (hoveredBook) {
            hoveredBook.targetZ = hoveredBook.baseZ + 0.28;
            canvas.style.cursor = 'pointer';
            setHoveredBookInfo(hoveredBook.spec);
          } else {
            canvas.style.cursor = 'default';
            setHoveredBookInfo(null);
          }
        }
      }
      requestRender();
    };

    const handlePointerLeave = () => {
      targetRotY = -0.22;
      targetRotX = 0.04;
      if (hoveredBook) {
        hoveredBook.targetZ = hoveredBook.baseZ;
        hoveredBook = null;
        setHoveredBookInfo(null);
      }
      canvas.style.cursor = 'default';
      requestRender();
    };

    const handleClick = (e: MouseEvent) => {
      const rect = canvas.getBoundingClientRect();
      _pointerNdc.x = ((e.clientX - rect.left) / rect.width) * 2 - 1;
      _pointerNdc.y = -((e.clientY - rect.top) / rect.height) * 2 + 1;
      raycaster.setFromCamera(_pointerNdc, camera);
      const hits = raycaster.intersectObjects(hitTargets, false);
      if (hits.length > 0) {
        const spec = hits[0].object.userData?.spec as SpineSpec | undefined;
        if (!spec) return;
        if (spec.isAdult) {
          setAdultWarningBook(spec);
        } else if (spec.query) {
          onSelectQueryRef.current(spec.query);
        }
      }
    };

    const handleResize = () => {
      if (!container) return;
      const w = container.clientWidth;
      const h = container.clientHeight;
      if (w === 0 || h === 0) return;
      camera.aspect = w / h;
      camera.updateProjectionMatrix();
      renderer.setSize(w, h);
      requestRender();
    };

    canvas.addEventListener('pointermove', handlePointerMove);
    canvas.addEventListener('pointerleave', handlePointerLeave);
    canvas.addEventListener('click', handleClick);
    window.addEventListener('resize', handleResize);

    return () => {
      disposed = true;
      cancelAnimationFrame(frameId);
      clearTimeout(frameId);
      canvas.removeEventListener('pointermove', handlePointerMove);
      canvas.removeEventListener('pointerleave', handlePointerLeave);
      canvas.removeEventListener('click', handleClick);
      canvas.removeEventListener('webglcontextlost', handleContextLost);
      window.removeEventListener('resize', handleResize);
      clearDynamicBooks();
      cabinetGeos.forEach((g) => g.dispose());
      cabinetMats.forEach((m) => m.dispose());
      cabinetTexs.forEach((t) => t.dispose());
      envTarget.dispose();
      renderer.dispose();
      sceneRef.current = null;
    };
  }, []);

  const handleBookActivate = (book: SpineSpec) => {
    if (book.isAdult) {
      setAdultWarningBook(book);
    } else {
      onSelectQuery(book.query);
    }
  };

  const renderPagination = () => {
    if (totalPages <= 1) {
      return (
        <span className="font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap shrink-0">
          {totalBooks} {totalBooks === 1 ? 'book' : 'books'} on shelf
        </span>
      );
    }
    return (
      <div className="flex items-center gap-1.5 shrink-0">
        <button
          type="button"
          onClick={() => setPage((p) => (p - 1 + totalPages) % totalPages)}
          aria-label="Previous shelf page"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-hairline bg-surface-elevated text-ink hover:border-lapis hover:text-lapis transition-colors cursor-pointer"
        >
          <ChevronLeft className="h-3.5 w-3.5" />
        </button>
        <span className="px-1 font-mono text-[11px] text-ink-muted tabular-nums whitespace-nowrap">
          {pageBooks.startNumber}–{pageBooks.endNumber} / {totalBooks}
        </span>
        <button
          type="button"
          onClick={() => setPage((p) => (p + 1) % totalPages)}
          aria-label="Next shelf page"
          className="flex h-7 w-7 items-center justify-center rounded-md border border-hairline bg-surface-elevated text-ink hover:border-lapis hover:text-lapis transition-colors cursor-pointer"
        >
          <ChevronRight className="h-3.5 w-3.5" />
        </button>
      </div>
    );
  };

  if (webglFallback) {
    const renderFallbackRow = (books: SpineSpec[], keyPrefix: string) => (
      <div>
        <div
          className="grid gap-1.5 items-end h-44"
          style={{ gridTemplateColumns: `repeat(${Math.max(books.length, 1)}, minmax(0, 1fr))` }}
        >
          {books.map((book) => (
            <button
              key={`${keyPrefix}::${book.title}::${book.author}`}
              type="button"
              onClick={() => handleBookActivate(book)}
              className="group relative flex h-full flex-col justify-between rounded-sm p-1 text-center transition-transform hover:-translate-y-1.5 cursor-pointer"
              style={{ backgroundColor: book.color, height: `${Math.round(book.height * 66)}%` }}
            >
              <span className="h-0.5 w-full opacity-80" style={{ backgroundColor: book.accent }} />
              <span
                className="mx-auto text-[10px] font-serif leading-tight [writing-mode:vertical-rl] rotate-180 break-words"
                style={{ color: book.accent }}
              >
                {book.title}
                {book.isAdult ? ' (18+)' : ''}
              </span>
              <span className="h-0.5 w-full opacity-80" style={{ backgroundColor: book.accent }} />
            </button>
          ))}
        </div>
        <div className="h-2.5 w-full rounded-sm bg-[#6A4D38]" />
      </div>
    );

    return (
      <div
        data-testid="desktop-bookshelf"
        data-total-books={totalBooks}
        className="relative flex h-full min-h-[340px] w-full flex-col justify-end gap-4 overflow-hidden rounded-xl border border-hairline bg-surface p-6"
      >
        {pageBooks.upper.length > 0 && renderFallbackRow(pageBooks.upper, 'upper')}
        {pageBooks.lower.length > 0 && renderFallbackRow(pageBooks.lower, 'lower')}
        <div className="flex items-center justify-between gap-3 text-xs text-ink-muted">
          <span>Click any spine to search</span>
          {renderPagination()}
        </div>

        {adultWarningBook && (
          <div className="mt-3 rounded-lg border border-hairline bg-surface-elevated p-3 text-xs">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-start gap-2">
                <AlertTriangle className="h-4 w-4 shrink-0 text-bronze mt-0.5" />
                <div>
                  <p className="font-semibold text-ink">
                    {adultWarningBook.title} · {adultWarningBook.author} (18+)
                  </p>
                  <p className="mt-0.5 text-ink-muted">{adultWarningBook.contentWarning}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setAdultWarningBook(null)}
                aria-label="Close warning"
                className="p-1 text-ink-muted hover:text-ink cursor-pointer"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              onClick={() => onSelectQuery(adultWarningBook.query)}
              className="mt-2.5 inline-flex items-center gap-1.5 rounded-md bg-lapis px-3 py-1.5 text-xs font-medium text-white dark:text-[#0E0D0B] cursor-pointer"
            >
              <span>Find this book</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        )}
      </div>
    );
  }

  return (
    <div
      data-testid="desktop-bookshelf"
      data-total-books={totalBooks}
      className="relative h-full min-h-[340px] w-full overflow-hidden rounded-xl border border-hairline bg-surface"
    >
      <div ref={containerRef} className="h-full w-full" />

      {/* Bottom hover readout + Prev/Next pagination arrows */}
      <div className="absolute inset-x-0 bottom-0 flex items-center justify-between gap-3 px-4 py-2.5 text-xs text-ink-muted bg-gradient-to-t from-surface via-surface/85 to-transparent">
        <span className="truncate min-w-0">
          {hoveredBookInfo
            ? hoveredBookInfo.isAdult
              ? `18+ · "${hoveredBookInfo.title}" by ${hoveredBookInfo.author}`
              : `Click to search "${hoveredBookInfo.title}"`
            : 'Hover or click a spine to search'}
        </span>
        {renderPagination()}
      </div>

      {/* Inline 18+ content warning prompt shown when a Dark Romance spine is clicked */}
      {adultWarningBook && (
        <div
          role="dialog"
          aria-label={`Content warning for ${adultWarningBook.title}`}
          data-testid="desktop-adult-warning"
          className="absolute inset-x-3 bottom-12 z-10 rounded-lg border border-hairline bg-surface-elevated p-3.5 shadow-lg"
        >
          <div className="flex items-start justify-between gap-2">
            <div className="flex items-start gap-2.5 min-w-0">
              <AlertTriangle className="h-4 w-4 shrink-0 text-bronze mt-0.5" aria-hidden="true" />
              <div className="min-w-0">
                <p className="text-xs text-ink-muted">
                  {adultWarningBook.language} · {adultWarningBook.filterGroup} · 18+
                </p>
                <p className="font-serif text-base font-semibold text-ink leading-snug">
                  {adultWarningBook.title}{' '}
                  <span className="font-sans text-xs font-normal text-ink-muted">
                    by {adultWarningBook.author}
                  </span>
                </p>
                <p className="mt-1 text-xs text-ink-muted leading-relaxed">
                  <strong className="text-ink font-medium">18+ Content Warning:</strong>{' '}
                  {adultWarningBook.contentWarning}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={() => setAdultWarningBook(null)}
              aria-label="Close content warning"
              className="flex h-7 w-7 shrink-0 items-center justify-center rounded text-ink-muted hover:text-ink cursor-pointer"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="mt-3 flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => setAdultWarningBook(null)}
              className="rounded-md border border-hairline bg-surface px-3 py-1.5 text-xs font-medium text-ink hover:bg-surface-elevated cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={() => onSelectQuery(adultWarningBook.query)}
              className="inline-flex items-center gap-1.5 rounded-md bg-lapis px-3.5 py-1.5 text-xs font-medium text-white dark:text-[#0E0D0B] hover:bg-lapis-hover cursor-pointer"
            >
              <span>Find this book</span>
              <ArrowRight className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>
      )}
    </div>
  );
}

