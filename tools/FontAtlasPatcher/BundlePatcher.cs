using AssetsTools.NET;
using AssetsTools.NET.Extra;

namespace enslo.OniFontPatchJp.FontAtlasPatcher;

/// <summary>
/// Adds glyphs to the font assets in an asset bundle.
/// </summary>
/// <remarks>The font assets must be in the legacy format, which TextMesh Pro 1.3 or older creates.</remarks>
public static class BundlePatcher
{
    /// <summary>The value of TextureFormat.Alpha8.</summary>
    private const int Alpha8 = 1;

    /// <param name="glyphsByFont">The glyphs to add, with the name of the font asset as the key.</param>
    /// <returns>The messages to report.</returns>
    public static List<string> Patch(string sourcePath, string destinationPath, IReadOnlyDictionary<string, List<GlyphImage>> glyphsByFont)
    {
        var messages = new List<string>();
        var manager = new AssetsManager();

        try
        {
            var bundle = manager.LoadBundleFile(sourcePath);
            var assets = manager.LoadAssetsFileFromBundle(bundle, 0);
            var resources = new Dictionary<string, byte[]>();
            var remaining = new HashSet<string>(glyphsByFont.Keys);

            foreach (var info in assets.file.GetAssetsOfType(AssetClassID.MonoBehaviour))
            {
                var font = manager.GetBaseField(assets, info);
                var name = font["m_Name"].AsString;

                if (font["m_glyphInfoList"].IsDummy || !glyphsByFont.TryGetValue(name, out var glyphs))
                {
                    continue;
                }

                var texture = manager.GetExtAsset(assets, font["atlas"]).baseField;
                AddGlyphs(font, OpenAtlas(bundle.file, texture, resources), glyphs);
                info.SetNewData(font);
                remaining.Remove(name);
                messages.Add($"{name}: added {glyphs.Count} glyphs");
            }

            if (remaining.Count > 0)
            {
                throw new InvalidDataException($"The bundle has no such font asset: {string.Join(", ", remaining)}");
            }

            foreach (var directory in bundle.file.BlockAndDirInfo.DirectoryInfos)
            {
                if (resources.TryGetValue(directory.Name, out var resource))
                {
                    directory.SetNewData(resource);
                }
            }

            bundle.file.BlockAndDirInfo.DirectoryInfos[0].SetNewData(assets.file);
            Save(bundle.file, destinationPath);
        }
        finally
        {
            manager.UnloadAll(true);
        }

        return messages;
    }

    private static void AddGlyphs(AssetTypeValueField font, FontAtlas atlas, List<GlyphImage> glyphs)
    {
        // TextMesh Pro spreads the distance field one pixel wider than the padding.
        var margin = (int)font["m_fontInfo"]["Padding"].AsFloat + 1;
        var top = font["m_fontInfo"]["Ascender"].AsFloat + GlyphImage.TopAboveAscender;
        var list = font["m_glyphInfoList"]["Array"];
        var entries = list.Children.ToDictionary(entry => entry["id"].AsInt);

        // Taller cells first, to fill the space evenly.
        foreach (var glyph in glyphs.OrderByDescending(glyph => glyph.Height).ThenByDescending(glyph => glyph.Width).ThenBy(glyph => glyph.CodePoint))
        {
            var cell = glyph.RenderDistanceField(margin, margin);
            var (x, y) = atlas.Place(cell, glyph.Width + (margin * 2), glyph.Height + (margin * 2));

            if (!entries.TryGetValue(glyph.CodePoint, out var entry))
            {
                entry = ValueBuilder.DefaultValueFieldFromArrayTemplate(list);
                entry["id"].AsInt = glyph.CodePoint;
                list.Children.Add(entry);
            }

            entry["x"].AsFloat = x + margin;
            entry["y"].AsFloat = y + margin;
            entry["width"].AsFloat = glyph.Width;
            entry["height"].AsFloat = glyph.Height;
            entry["xOffset"].AsFloat = glyph.Left;
            entry["yOffset"].AsFloat = top - glyph.Top;
            entry["xAdvance"].AsFloat = glyph.XAdvance;
            entry["scale"].AsFloat = 1;
        }
    }

    /// <summary>
    /// Opens the texture of a font asset, whose pixels are in a separate file in the bundle.
    /// </summary>
    /// <param name="resources">The contents of the files opened so far, with the name of the file as the key.</param>
    private static FontAtlas OpenAtlas(AssetBundleFile bundle, AssetTypeValueField texture, Dictionary<string, byte[]> resources)
    {
        var width = texture["m_Width"].AsInt;
        var height = texture["m_Height"].AsInt;
        var stream = texture["m_StreamData"];

        if (texture["m_TextureFormat"].AsInt != Alpha8 || stream["size"].AsLong != (long)width * height)
        {
            throw new InvalidDataException($"{texture["m_Name"].AsString}: The atlas must be an Alpha8 texture without mipmaps.");
        }

        var name = Path.GetFileName(stream["path"].AsString);
        if (!resources.TryGetValue(name, out var resource))
        {
            bundle.GetFileRange(bundle.GetFileIndex(name), out var offset, out var length);
            bundle.DataReader.Position = offset;
            resource = bundle.DataReader.ReadBytes((int)length);
            resources.Add(name, resource);
        }

        return new FontAtlas(resource, stream["offset"].AsInt, width, height);
    }

    private static void Save(AssetBundleFile bundle, string path)
    {
        using var uncompressed = new MemoryStream();
        bundle.Write(new AssetsFileWriter(uncompressed));

        uncompressed.Position = 0;
        var written = new AssetBundleFile();
        written.Read(new AssetsFileReader(uncompressed));

        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        using var writer = new AssetsFileWriter(path);
        written.Pack(writer, AssetBundleCompressionType.LZMA, blockDirAtEnd: false);
    }
}
