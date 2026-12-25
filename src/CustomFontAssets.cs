
using System.Collections.Generic;
using System.IO;
using System.Linq;
using TMPro;
using UnityEngine;

namespace enslo.OniFontPatchJp
{
    public record CustomFontAssets(TMP_FontAsset Title, TMP_FontAsset Head, TMP_FontAsset Description)
    {
        internal const string LogPrefix = "[OniFontPatchJp]";

        private static readonly int MainTexProperty = Shader.PropertyToID("_MainTex");
        private static readonly int TextureWidthProperty = Shader.PropertyToID("_TextureWidth");
        private static readonly int TextureHeightProperty = Shader.PropertyToID("_TextureHeight");
        private static readonly int GradientScaleProperty = Shader.PropertyToID("_GradientScale");

        public static CustomFontAssets Load(string rootPath, FontConfig config)
        {
            var subdir = Application.platform switch
            {
                RuntimePlatform.WindowsPlayer => "win",
                RuntimePlatform.OSXPlayer => "mac",
                _ => "linux"
            };
            var bundlePath = Path.Combine(rootPath, "assets", subdir, "fonts.bundle");

            // The fonts of the game must be collected before the bundle is loaded, to tell them from the bundled ones.
            var gameFonts = Resources.FindObjectsOfTypeAll<TMP_FontAsset>();
            var defaultFont = gameFonts.First(asset => asset.name == "NotoSansCJKjp-Regular");

            var bundle = AssetBundle.LoadFromFile(bundlePath);
            if (bundle == null)
            {
                throw new IOException($"Failed to load the asset bundle: {bundlePath}");
            }

            // Materials are loaded as well, because a legacy font asset loses the reference to its own (see AssignMaterial).
            var assets = bundle.LoadAllAssets();
            bundle.Unload(false);

            var fonts = assets.OfType<TMP_FontAsset>().ToArray();
            var materials = assets.OfType<Material>().ToArray();

            if (fonts.Length == 0)
            {
                Debug.LogWarning($"{LogPrefix} No font asset was found in the asset bundle: {bundlePath}");
            }

            foreach (var font in fonts)
            {
                var upgraded = LegacyFontAssetUpgrader.IsLegacy(font);

                if (upgraded)
                {
                    LegacyFontAssetUpgrader.Upgrade(font);
                }

                var materialSource = AssignMaterial(font, materials, defaultFont);
                var shaderReplaced = UseShaderOfGame(font, gameFonts, defaultFont);

                // Draws the characters that the font does not have with the font the game uses for Japanese.
                font.fallbackFontAssetTable = new List<TMP_FontAsset> { defaultFont };

                if (font.material == null || font.atlasTexture == null)
                {
                    throw new InvalidDataException($"The font asset [{font.name}] is not usable: material={materialSource}, hasAtlas={font.atlasTexture != null}");
                }

                Debug.Log($"{LogPrefix} Loaded the font asset [{font.name}]:"
                    + $" material={materialSource},"
                    + $" version={font.version}, upgraded={upgraded},"
                    + $" glyphs={font.glyphTable.Count}, characters={font.characterTable.Count},"
                    + $" atlas={font.atlasWidth}x{font.atlasHeight},"
                    + $" shader={DescribeShader(font)}, shaderReplaced={shaderReplaced}");
            }

            return new CustomFontAssets(
                fonts.FirstOrDefault(font => font.name == config.Title) ?? defaultFont,
                fonts.FirstOrDefault(font => font.name == config.Head) ?? defaultFont,
                fonts.FirstOrDefault(font => font.name == config.Description) ?? defaultFont
            );
        }

        /// <summary>
        /// Makes sure the font asset has a material.
        /// </summary>
        /// <remarks>
        /// A legacy font asset stores its material under the old field name "material".
        /// The current TextMesh Pro renamed the field and declares the old name with FormerlySerializedAs,
        /// but the game does not apply it when loading the bundle, so the reference is lost.
        /// The material itself is still in the bundle, named after the font asset.
        /// </remarks>
        /// <returns>Where the material came from, for the log.</returns>
        private static string AssignMaterial(TMP_FontAsset font, Material[] materials, TMP_FontAsset defaultFont)
        {
            var source = "assigned";
            var material = font.material;

            if (material == null)
            {
                source = "found by name";
                material = materials.FirstOrDefault(candidate => candidate.name == $"{font.name} Material");
            }

            if (material == null && defaultFont.material != null)
            {
                source = "created";
                material = new Material(defaultFont.material) { name = $"{font.name} Material" };
                material.SetFloat(TextureWidthProperty, font.atlasWidth);
                material.SetFloat(TextureHeightProperty, font.atlasHeight);
                material.SetFloat(GradientScaleProperty, font.atlasPadding + 1);
            }

            if (material == null)
            {
                Debug.LogWarning($"{LogPrefix} No material is available for the font asset [{font.name}].");
                return "none";
            }

            if (material.GetTexture(MainTexProperty) != font.atlasTexture)
            {
                material.SetTexture(MainTexProperty, font.atlasTexture);
            }

            font.material = material;
            return source;
        }

        /// <summary>
        /// Replaces the shader from the bundle with the one the game has.
        /// The bundled one was compiled by an old version of Unity, and is not guaranteed to work on the current one.
        /// </summary>
        /// <returns>Whether the shader was replaced.</returns>
        private static bool UseShaderOfGame(TMP_FontAsset font, TMP_FontAsset[] gameFonts, TMP_FontAsset defaultFont)
        {
            var material = font.material;
            if (material == null)
            {
                Debug.LogWarning($"{LogPrefix} The font asset [{font.name}] has no material.");
                return false;
            }

            var bundled = material.shader;
            var shader = gameFonts
                .Where(gameFont => gameFont.material != null && gameFont.material.shader != null)
                .Select(gameFont => gameFont.material.shader)
                .FirstOrDefault(gameShader => bundled != null && gameShader.name == bundled.name);

            if (shader == null && (bundled == null || !bundled.isSupported) && defaultFont.material != null)
            {
                shader = defaultFont.material.shader;
            }

            if (shader == null || shader == bundled)
            {
                return false;
            }

            material.shader = shader;
            return true;
        }

        private static string DescribeShader(TMP_FontAsset font)
        {
            var shader = font.material != null ? font.material.shader : null;

            return shader != null ? $"{shader.name} (supported={shader.isSupported})" : "none";
        }
    }
}
