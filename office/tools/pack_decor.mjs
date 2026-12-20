// Packs the decor GLBs from tools/decor.py for the web:
//   textures -> KTX2 / UASTC (GPU-compressed: ~1 byte per texel in video memory
//               instead of 4 for decoded WebP, at near-source quality)
//   meshes   -> quantized + EXT_meshopt_compression
//
//   cd /home/claude/ktx && node /path/to/office/tools/pack_decor.mjs in.glb out.glb ...
// (needs @gltf-transform/{core,extensions,functions}, ktx2-encoder, meshoptimizer, sharp)
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRTextureBasisu } from '@gltf-transform/extensions';
import { dedup, prune, quantize, meshopt, reorder } from '@gltf-transform/functions';
import { MeshoptEncoder, MeshoptDecoder } from 'meshoptimizer';
import { encodeToKTX2 } from 'ktx2-encoder';
import sharp from 'sharp';

await MeshoptEncoder.ready;
await MeshoptDecoder.ready;
const io = new NodeIO().registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({ 'meshopt.encoder': MeshoptEncoder, 'meshopt.decoder': MeshoptDecoder });

const decode = async (buf) => {
    const { data, info } = await sharp(Buffer.from(buf)).ensureAlpha().raw().toBuffer({ resolveWithObject: true });
    return { width: info.width, height: info.height, data };
};

function slots(texture, doc) {
    const root = doc.getRoot();
    return new Set(texture.getGraph().listParentEdges(texture).filter((e) => e.getParent() !== root).map((e) => e.getName()));
}

const args = process.argv.slice(2);
for (let i = 0; i < args.length; i += 2) {
    const [src, dst] = [args[i], args[i + 1]];
    const doc = await io.read(src);
    let before = 0, after = 0;
    for (const tex of doc.getRoot().listTextures()) {
        const s = slots(tex, doc);
        const color = s.has('baseColorTexture') || s.has('emissiveTexture');
        const normal = s.has('normalTexture');
        let image = tex.getImage();
        before += image.byteLength;
        if (normal) {
            // Normals carry the fine relief; half the colour resolution is enough and
            // they need UASTC (ETC1S blocks show as facets in lighting).
            const meta = await sharp(Buffer.from(image)).metadata();
            image = await sharp(Buffer.from(image)).resize(Math.max(256, meta.width >> 1)).png().toBuffer();
        }
        const meta = await sharp(Buffer.from(image)).metadata();
        if (meta.width * meta.height > 12e6) {
            // The Basis encoder caps a slice at ~12 Mpix: 4K atlases go to 2896 px (8.4 Mpix).
            image = await sharp(Buffer.from(image)).resize(2896, 2896).png().toBuffer();
        }
        const ktx = await encodeToKTX2(image, normal ? {
            isUASTC: true, isNormalMap: true, isInputSRGB: false, isSetKTX2SRGBTransferFunc: false,
            generateMipmap: true, needSupercompression: true, imageDecoder: decode,
        } : {
            // Colour and roughness: ETC1S at maximum quality, transcoded to BC1/BC3 or ETC.
            isUASTC: false, qualityLevel: 255, compressionLevel: 4,
            isInputSRGB: color, isSetKTX2SRGBTransferFunc: color,
            generateMipmap: true, imageDecoder: decode,
        });
        after += ktx.byteLength;
        tex.setImage(ktx);
        tex.setMimeType('image/ktx2');
    }
    doc.createExtension(KHRTextureBasisu).setRequired(true);
    const webp = doc.getRoot().listExtensionsUsed().find((e) => e.extensionName === 'EXT_texture_webp');
    webp?.dispose();
    await doc.transform(
        dedup(), prune(),
        reorder({ encoder: MeshoptEncoder }),
        quantize({ quantizeTexcoord: 14, quantizeNormal: 10 }),
        meshopt({ encoder: MeshoptEncoder, level: 'medium' }),
    );
    await io.write(dst, doc);
    console.log(dst.split('/').pop(), 'textures', (before / 1048576).toFixed(1), '->', (after / 1048576).toFixed(1), 'MB');
}
