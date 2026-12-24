namespace enslo.OniFontPatchJp.FontAtlasPatcher;

/// <summary>
/// The texture of a font asset, with 8 bits per pixel. The rows are stored from the bottom to the top.
/// </summary>
public sealed class FontAtlas
{
    private readonly byte[] buffer;
    private readonly int offset;
    private readonly int width;
    private readonly int height;

    /// <summary>The number of used pixels in the rectangle from the top left corner, for finding unused space quickly.</summary>
    private readonly int[] usedBefore;
    private readonly List<(int X, int Y, int Width, int Height)> placed = [];

    public FontAtlas(byte[] buffer, int offset, int width, int height)
    {
        this.buffer = buffer;
        this.offset = offset;
        this.width = width;
        this.height = height;

        var stride = width + 1;
        usedBefore = new int[stride * (height + 1)];
        for (var y = 0; y < height; y++)
        {
            var row = 0;
            for (var x = 0; x < width; x++)
            {
                row += buffer[IndexOf(x, y)] != 0 ? 1 : 0;
                usedBefore[((y + 1) * stride) + x + 1] = usedBefore[(y * stride) + x + 1] + row;
            }
        }
    }

    /// <summary>
    /// Writes a cell into the first unused space.
    /// </summary>
    /// <returns>The position of the cell, from the top left corner of the atlas.</returns>
    public (int X, int Y) Place(byte[] cell, int cellWidth, int cellHeight)
    {
        var (left, top) = FindSpace(cellWidth, cellHeight);

        for (var y = 0; y < cellHeight; y++)
        {
            for (var x = 0; x < cellWidth; x++)
            {
                buffer[IndexOf(left + x, top + y)] = cell[(y * cellWidth) + x];
            }
        }

        placed.Add((left, top, cellWidth, cellHeight));
        return (left, top);
    }

    private (int X, int Y) FindSpace(int cellWidth, int cellHeight)
    {
        var stride = width + 1;

        for (var y = 0; y + cellHeight <= height; y++)
        {
            for (var x = 0; x + cellWidth <= width; x++)
            {
                var used = usedBefore[((y + cellHeight) * stride) + x + cellWidth]
                    - usedBefore[(y * stride) + x + cellWidth]
                    - usedBefore[((y + cellHeight) * stride) + x]
                    + usedBefore[(y * stride) + x];

                if (used == 0 && !placed.Exists(other =>
                    x < other.X + other.Width && other.X < x + cellWidth
                    && y < other.Y + other.Height && other.Y < y + cellHeight))
                {
                    return (x, y);
                }
            }
        }

        throw new InvalidOperationException($"The atlas has no space left for a cell of {cellWidth}x{cellHeight} px.");
    }

    private int IndexOf(int x, int y) => offset + ((height - 1 - y) * width) + x;
}
