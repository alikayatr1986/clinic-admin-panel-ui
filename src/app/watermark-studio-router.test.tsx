import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { createBrowserRouter, Outlet, RouterProvider } from 'react-router-dom';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AdminApp } from './AdminApp';
import { NavigationBoundary } from './navigation';
import { adminRouteContracts } from './route-contract';
import { WatermarkStudioRoute } from './RoutePages';
import { AdminSessionSuspendedContext } from '../lib/admin-session-status';
import { authApi } from '../features/auth/services/auth.service';
import { ApiError } from '../lib/api';
import { stubRecordingAudioContext } from '../features/watermark-studio/utils/video-export-test.utils';
import { queryClient } from '../lib/query-client';

function mountAt(path: string) {
  window.history.replaceState({}, '', path);
  const router = createBrowserRouter(
    [{ element: <NavigationBoundary />, children: [{ element: <AdminApp />, children: adminRouteContracts }] }],
    { basename: '/admin' },
  );
  render(<RouterProvider router={router} />);
  return router;
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  queryClient.clear();
  vi.restoreAllMocks();
});

describe('protected watermark studio route', () => {
  it('allows admin direct entry, marks menu current, and keeps offline-tab guidance visible', async () => {
    vi.spyOn(authApi, 'session').mockResolvedValue({
      data: { username: 'clinic-admin', role: 'admin', expires_at: '2030-01-01' },
    });

    const router = mountAt('/admin/watermark-studio');
    expect(await screen.findByRole('heading', { name: 'Watermark Studio' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Media library' })).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Live preview' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Auto subtitles' })).not.toBeInTheDocument();
    expect(screen.getByText(/Keep this signed-in tab open for offline SRT work/)).toBeInTheDocument();

    const navLinks = screen.getAllByRole('link', { name: 'Watermark Studio' });
    expect(navLinks.some((link) => link.getAttribute('aria-current') === 'page')).toBe(true);
    router.dispose();
  });

  it('retries the production catalog and displays the saved model and destination', async () => {
    vi.spyOn(authApi, 'session').mockResolvedValue({
      data: { username: 'clinic-admin', role: 'admin', expires_at: '2030-01-01', studio_ai_enabled: true },
    });
    const request = vi.fn()
      .mockResolvedValueOnce(Response.json({ error: { code: 'SERVICE_UNAVAILABLE' } }, { status: 503 }))
      .mockResolvedValueOnce(Response.json({
        data: [{ id: 'fixture', revision: 1, name: 'Fixture provider', model: 'fixture-model', base_url: 'https://example.com/v1' }],
      }));
    vi.stubGlobal('fetch', request);

    const router = mountAt('/admin/watermark-studio');
    const retry = await screen.findByRole('button', { name: 'Retry saved models' });
    await userEvent.click(retry);
    expect(await screen.findByText('Fixture provider')).toBeInTheDocument();
    expect(screen.getByText('fixture-model')).toBeInTheDocument();
    expect(screen.getByText('https://example.com/v1')).toBeInTheDocument();
    expect(request).toHaveBeenCalledTimes(2);
    expect(request.mock.calls[0][0]).toBe('/admin/api/studio/production/ai-providers');
    router.dispose();
  });

  it('moves focus to the Watermark Studio heading when navigating from the menu', async () => {
    vi.spyOn(authApi, 'session').mockResolvedValue({
      data: { username: 'clinic-admin', role: 'admin', expires_at: '2030-01-01' },
    });

    const router = mountAt('/admin/');
    const user = userEvent.setup();
    const [menuLink] = await screen.findAllByRole('link', { name: 'Watermark Studio' });
    await user.click(menuLink);

    const heading = await screen.findByRole('heading', { name: 'Watermark Studio' });
    await waitFor(() => expect(heading).toHaveFocus());
    expect(window.location.pathname).toBe('/admin/watermark-studio');
    router.dispose();
  });

  it('hides menu entry and denies direct entry for staff accounts', async () => {
    vi.spyOn(authApi, 'session').mockResolvedValue({
      data: { username: 'clinic-staff', role: 'staff', expires_at: '2030-01-01' },
    });

    const router = mountAt('/admin/watermark-studio');
    expect(await screen.findByRole('alert')).toHaveTextContent('Access denied. Administrator access is required.');
    expect(screen.queryByRole('heading', { name: 'Media library' })).not.toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Watermark Studio' })).not.toBeInTheDocument();
    router.dispose();
  });

  it('returns signed-out operators to /admin/watermark-studio after admin sign-in', async () => {
    const sessionSpy = vi
      .spyOn(authApi, 'session')
      .mockRejectedValueOnce(new ApiError(401, 'UNAUTHORIZED', 'Unauthorized'))
      .mockResolvedValueOnce({
        data: { username: 'clinic-admin', role: 'admin', expires_at: '2030-01-01' },
      });
    vi.spyOn(authApi, 'login').mockResolvedValue({ data: { session_id: 'sess-1' } });

    const router = mountAt('/admin/watermark-studio');
    const user = userEvent.setup();
    await user.type(await screen.findByLabelText('Username'), 'clinic-admin');
    await user.type(screen.getByLabelText('Password'), 'secret-pass');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Media library' })).toBeInTheDocument();
    expect(window.location.pathname).toBe('/admin/watermark-studio');
    expect(sessionSpy).toHaveBeenCalledTimes(2);
    router.dispose();
  });

  it('keeps Studio unmounted on session outage and enforces role check on retry', async () => {
    vi.spyOn(authApi, 'session')
      .mockRejectedValueOnce(new ApiError(503, 'SERVICE_UNAVAILABLE', 'Session service unavailable'))
      .mockResolvedValueOnce({
        data: { username: 'clinic-staff', role: 'staff', expires_at: '2030-01-01' },
      });

    const router = mountAt('/admin/watermark-studio');
    const user = userEvent.setup();

    expect(await screen.findByRole('heading', { name: 'Unable to verify your session' })).toBeInTheDocument();
    expect(screen.getByRole('alert')).toHaveTextContent('Session service unavailable');
    expect(screen.queryByRole('heading', { name: 'Media library' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Retry' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Access denied. Administrator access is required.');
    expect(screen.queryByRole('heading', { name: 'Media library' })).not.toBeInTheDocument();
    router.dispose();
  });

  it('guards dirty navigation and revokes object URLs on confirmed departure or sign-out', async () => {
    vi.spyOn(authApi, 'session').mockResolvedValue({
      data: { username: 'clinic-admin', role: 'admin', expires_at: '2030-01-01' },
    });
    vi.spyOn(authApi, 'logout').mockResolvedValue({ data: { ok: true } });
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:dirty-media');
    const revokeSpy = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const OriginalImage = globalThis.Image;
    class MockImage {
      naturalWidth = 800;
      naturalHeight = 600;
      onload: (() => void) | null = null;
      set src(_v: string) {
        queueMicrotask(() => this.onload?.());
      }
    }
    vi.stubGlobal('Image', MockImage);

    try {
      const router = mountAt('/admin/watermark-studio');
      const user = userEvent.setup();
      await screen.findByRole('heading', { name: 'Media library' });

      const mediaInput = document.querySelector('input[type="file"][multiple]') as HTMLInputElement;
      fireEvent.change(mediaInput, {
        target: { files: [new File(['img'], 'clinic.png', { type: 'image/png' })] },
      });
      await screen.findByText('clinic.png');

      const confirmSpy = vi.spyOn(window, 'confirm').mockReturnValueOnce(false).mockReturnValueOnce(true);
      const [dashboardLink] = screen.getAllByRole('link', { name: 'Dashboard' });
      await user.click(dashboardLink);
      expect(confirmSpy).toHaveBeenCalledTimes(1);
      expect(window.location.pathname).toBe('/admin/watermark-studio');
      expect(screen.getByText('clinic.png')).toBeInTheDocument();

      await user.click(screen.getByRole('button', { name: 'Sign out' }));
      expect(confirmSpy).toHaveBeenCalledTimes(2);
      await waitFor(() => expect(window.location.pathname).toBe('/admin/login'));
      expect(revokeSpy).toHaveBeenCalledWith('blob:dirty-media');
      router.dispose();
    } finally {
      vi.stubGlobal('Image', OriginalImage);
    }
  });

  it('stops active video export via AdminSessionSuspendedContext and WatermarkStudioRoute without download', async () => {
    const OriginalMediaRecorder = globalThis.MediaRecorder;
    const originalCaptureStream = HTMLCanvasElement.prototype.captureStream;
    const originalCreateElement = document.createElement.bind(document);

    stubRecordingAudioContext();
    HTMLCanvasElement.prototype.captureStream = vi.fn(
      () =>
        ({
          getTracks: () => [{ stop: vi.fn() }],
          addTrack: vi.fn(),
        }) as unknown as MediaStream,
    );

    let delayedStop!: () => void;
    class RouteMediaRecorder {
      static isTypeSupported = (mime: string) => mime.startsWith('video/webm');
      mimeType = 'video/webm';
      state = 'inactive';
      ondataavailable: ((e: { data: Blob }) => void) | null = null;
      onstop: (() => void) | null = null;
      start() {
        this.state = 'recording';
        delayedStop = () => {
          this.state = 'inactive';
          this.ondataavailable?.({ data: new Blob(['late'], { type: 'video/webm' }) });
          this.onstop?.();
        };
      }
      stop() {
        this.state = 'inactive';
      }
    }
    vi.stubGlobal('MediaRecorder', RouteMediaRecorder);

    const mockCtx = {
      clearRect: vi.fn(),
      fillRect: vi.fn(),
      drawImage: vi.fn(),
      fillText: vi.fn(),
      strokeText: vi.fn(),
      measureText: vi.fn(() => ({ width: 50 })),
      save: vi.fn(),
      restore: vi.fn(),
      translate: vi.fn(),
      rotate: vi.fn(),
      setTransform: vi.fn(),
      fillStyle: '',
      strokeStyle: '',
      lineWidth: 1,
      font: '',
      textAlign: 'left',
      textBaseline: 'alphabetic',
      globalAlpha: 1,
      imageSmoothingEnabled: false,
      imageSmoothingQuality: 'low',
    } as unknown as CanvasRenderingContext2D;

    vi.spyOn(document, 'createElement').mockImplementation(((tagName: string) => {
      const el = originalCreateElement(tagName);
      if (tagName === 'canvas') {
        vi.spyOn(el as HTMLCanvasElement, 'getContext').mockReturnValue(mockCtx);
      }
      if (tagName === 'video') {
        Object.defineProperties(el, {
          videoWidth: { value: 640, configurable: true },
          videoHeight: { value: 360, configurable: true },
          duration: { value: 4, configurable: true },
          play: { value: vi.fn().mockResolvedValue(undefined) },
          pause: { value: vi.fn() },
          load: { value: vi.fn() },
        });
        Object.defineProperty(el, 'paused', { value: true, configurable: true });
        Object.defineProperty(el, 'src', {
          set(val: string) {
            if (val) queueMicrotask(() => el.onloadeddata?.(new Event('loadeddata')));
          },
        });
      }
      return el;
    }) as typeof document.createElement);

    const clickSpy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => {});
    vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:route-video');
    vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => {});

    const outletCtx = {
      session: { username: 'clinic-admin', role: 'admin' as const, expires_at: '2030-01-01' },
      onExpired: vi.fn(),
      navigate: vi.fn(),
      registerBlocker: vi.fn(),
      blogReturn: '/admin/blogs',
      galleryReturn: '/admin/gallery',
      onBlogDeleted: vi.fn(),
    };

    window.history.replaceState({}, '', '/admin/watermark-studio');
    const router = createBrowserRouter(
      [
        {
          path: '/watermark-studio',
          element: <Outlet context={outletCtx} />,
          children: [{ index: true, element: <WatermarkStudioRoute /> }],
        },
      ],
      { basename: '/admin' },
    );

    try {
      const { rerender } = render(
        <AdminSessionSuspendedContext.Provider value={false}>
          <RouterProvider router={router} />
        </AdminSessionSuspendedContext.Provider>,
      );

      const mediaInput = await screen.findByLabelText('Drop photos and videos here');
      fireEvent.change(mediaInput, {
        target: { files: [new File(['v1'], 'route-clip.mp4', { type: 'video/mp4' })] },
      });
      await screen.findByText('Target: route-clip.mp4');

      const user = userEvent.setup();
      await user.click(screen.getByRole('button', { name: 'Export branded video' }));
      await screen.findByRole('button', { name: 'Cancel export' });

      rerender(
        <AdminSessionSuspendedContext.Provider value={true}>
          <RouterProvider router={router} />
        </AdminSessionSuspendedContext.Provider>,
      );
      delayedStop();
      expect(await screen.findByText(/Session expired\. Active export stopped/i)).toBeInTheDocument();
      expect(clickSpy).not.toHaveBeenCalled();
      router.dispose();
    } finally {
      vi.stubGlobal('MediaRecorder', OriginalMediaRecorder);
      HTMLCanvasElement.prototype.captureStream = originalCaptureStream;
    }
  });
});
