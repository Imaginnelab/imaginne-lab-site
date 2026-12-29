// <model-viewer> fetches the decoders of compressed models (Draco meshes, KTX2 textures) from a
// Google CDN by default. The site's Content Security Policy refuses that, so compressed models
// failed to open ("Could not load 3D"). The decoders are served from this site instead
// (public/assets/draco and public/assets/basis, copied from three's examples). The locations
// must be set before the library is first imported, so every page loads it through here.
export const DRACO_DECODER_PATH = '/assets/draco/';
export const KTX2_TRANSCODER_PATH = '/assets/basis/';

type ViewerConfig = { dracoDecoderLocation?: string; ktx2TranscoderLocation?: string };
let library: Promise<unknown> | null = null;

export function loadModelViewer(): Promise<unknown> {
  if (!library) {
    const scope = globalThis as typeof globalThis & { ModelViewerElement?: ViewerConfig };
    scope.ModelViewerElement = { ...scope.ModelViewerElement, dracoDecoderLocation: DRACO_DECODER_PATH, ktx2TranscoderLocation: KTX2_TRANSCODER_PATH };
    library = import('@google/model-viewer').catch((error: unknown) => { library = null; throw error; });
  }
  return library;
}
