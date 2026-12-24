using System.Globalization;
using StbImageSharp;

namespace enslo.OniFontPatchJp.FontAtlasPatcher;

/// <summary>
/// A glyph drawn as an image, converted into the form stored in a font atlas.
/// </summary>
/// <remarks>
/// The image is black on white, and is <see cref="PixelsPerUnit"/> times as large as the glyph on the atlas.
/// Its left edge is the pen position, its width is the advance, and its top edge is <see cref="TopAboveAscender"/> above the ascender of the font.
/// </remarks>
public sealed class GlyphImage
{
    public const int PixelsPerUnit = 16;

    /// <summary>The distance from the ascender of the font to the top edge of the image, on the atlas.</summary>
    public const int TopAboveAscender = 2;

    private readonly bool[] ink;
    private readonly int imageWidth;
    private readonly int imageHeight;

    public string Name { get; }
    public int CodePoint { get; }
    public int ImageHeight => imageHeight;

    /// <summary>The box enclosing the ink, on the atlas. It is snapped to whole pixels.</summary>
    public int Left { get; }
    public int Top { get; }
    public int Width { get; }
    public int Height { get; }

    public float XAdvance => (float)imageWidth / PixelsPerUnit;

    private GlyphImage(string name, int codePoint, bool[] ink, int imageWidth, int imageHeight)
    {
        Name = name;
        CodePoint = codePoint;
        this.ink = ink;
        this.imageWidth = imageWidth;
        this.imageHeight = imageHeight;

        int left = int.MaxValue, top = int.MaxValue, right = -1, bottom = -1;
        for (var y = 0; y < imageHeight; y++)
        {
            for (var x = 0; x < imageWidth; x++)
            {
                if (ink[(y * imageWidth) + x])
                {
                    left = Math.Min(left, x);
                    right = Math.Max(right, x);
                    top = Math.Min(top, y);
                    bottom = Math.Max(bottom, y);
                }
            }
        }

        if (right < 0)
        {
            throw new InvalidDataException($"{name}: The image is blank.");
        }

        Left = left / PixelsPerUnit;
        Top = top / PixelsPerUnit;
        Width = (right / PixelsPerUnit) + 1 - Left;
        Height = (bottom / PixelsPerUnit) + 1 - Top;
    }

    /// <summary>
    /// Loads an image. The file name must begin with the code point in hexadecimal, such as "5B75_孵.png".
    /// </summary>
    public static GlyphImage Load(string path)
    {
        var name = Path.GetFileName(path);
        var stem = Path.GetFileNameWithoutExtension(path);
        var separator = stem.IndexOf('_');
        var hex = separator < 0 ? stem : stem[..separator];

        if (!int.TryParse(hex, NumberStyles.AllowHexSpecifier, CultureInfo.InvariantCulture, out var codePoint))
        {
            throw new InvalidDataException($"{name}: The file name must begin with a code point in hexadecimal.");
        }

        if (separator >= 0 && stem[(separator + 1)..] != char.ConvertFromUtf32(codePoint))
        {
            throw new InvalidDataException($"{name}: The code point and the character in the file name do not match.");
        }

        var image = ImageResult.FromMemory(File.ReadAllBytes(path), ColorComponents.RedGreenBlueAlpha);
        var ink = new bool[image.Width * image.Height];
        for (var i = 0; i < ink.Length; i++)
        {
            var brightness = (image.Data[i * 4] + image.Data[(i * 4) + 1] + image.Data[(i * 4) + 2]) / 3;
            ink[i] = brightness < 128 && image.Data[(i * 4) + 3] >= 128;
        }

        return new GlyphImage(name, codePoint, ink, image.Width, image.Height);
    }

    /// <summary>
    /// Renders the signed distance field of the box with a margin around it.
    /// </summary>
    /// <param name="margin">The width of the margin on each side, in pixels of the atlas.</param>
    /// <param name="spread">The distance from the outline at which the value reaches 0 or 255, in pixels of the atlas.</param>
    /// <returns>The values from the top row to the bottom.</returns>
    public byte[] RenderDistanceField(int margin, float spread)
    {
        // The margin is also added to the image, so that the outline is closed where the ink touches the edge.
        var padding = margin * PixelsPerUnit;
        var width = (Width * PixelsPerUnit) + (padding * 2);
        var height = (Height * PixelsPerUnit) + (padding * 2);
        var inside = new bool[width * height];

        for (var y = 0; y < Height * PixelsPerUnit; y++)
        {
            for (var x = 0; x < Width * PixelsPerUnit; x++)
            {
                var imageX = x + (Left * PixelsPerUnit);
                var imageY = y + (Top * PixelsPerUnit);
                inside[((y + padding) * width) + x + padding] = imageX < imageWidth && imageY < imageHeight && ink[(imageY * imageWidth) + imageX];
            }
        }

        var toInk = DistanceTransform.Compute(inside, width, height, true);
        var toBackground = DistanceTransform.Compute(inside, width, height, false);

        var cellWidth = Width + (margin * 2);
        var cellHeight = Height + (margin * 2);
        var field = new byte[cellWidth * cellHeight];

        for (var cellY = 0; cellY < cellHeight; cellY++)
        {
            for (var cellX = 0; cellX < cellWidth; cellX++)
            {
                // The center of a pixel of the atlas is at the corner shared by four pixels of the image.
                var centerX = (cellX * PixelsPerUnit) + (PixelsPerUnit / 2);
                var centerY = (cellY * PixelsPerUnit) + (PixelsPerUnit / 2);
                var sum = 0.0;

                for (var y = centerY - 1; y <= centerY; y++)
                {
                    for (var x = centerX - 1; x <= centerX; x++)
                    {
                        // The outline runs half a pixel before the center of the nearest pixel on the other side.
                        var i = (y * width) + x;
                        sum += inside[i] ? toBackground[i] - 0.5 : 0.5 - toInk[i];
                    }
                }

                var distance = sum / 4 / PixelsPerUnit;
                field[(cellY * cellWidth) + cellX] = (byte)Math.Clamp(Math.Round(127.5 + (distance * 127.5 / spread)), 0, 255);
            }
        }

        return field;
    }
}
