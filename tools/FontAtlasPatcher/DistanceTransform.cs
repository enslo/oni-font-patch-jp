namespace enslo.OniFontPatchJp.FontAtlasPatcher;

/// <summary>
/// The exact Euclidean distance transform by Felzenszwalb and Huttenlocher.
/// </summary>
public static class DistanceTransform
{
    private const double Infinity = 1e12;

    /// <summary>
    /// Computes the distance from each pixel to the nearest one that has the specified value.
    /// </summary>
    public static double[] Compute(bool[] mask, int width, int height, bool target)
    {
        var distances = new double[mask.Length];
        for (var i = 0; i < mask.Length; i++)
        {
            distances[i] = mask[i] == target ? 0 : Infinity;
        }

        var length = Math.Max(width, height);
        var line = new double[length];
        var vertices = new int[length];
        var boundaries = new double[length + 1];

        for (var x = 0; x < width; x++)
        {
            TransformLine(distances, x, width, height, line, vertices, boundaries);
        }

        for (var y = 0; y < height; y++)
        {
            TransformLine(distances, y * width, 1, width, line, vertices, boundaries);
        }

        for (var i = 0; i < distances.Length; i++)
        {
            distances[i] = Math.Sqrt(distances[i]);
        }

        return distances;
    }

    /// <summary>Replaces the values on a line with the lower envelope of the parabolas rooted at them.</summary>
    private static void TransformLine(double[] values, int start, int step, int count, double[] line, int[] vertices, double[] boundaries)
    {
        for (var i = 0; i < count; i++)
        {
            line[i] = values[start + (i * step)];
        }

        var last = 0;
        vertices[0] = 0;
        boundaries[0] = double.NegativeInfinity;
        boundaries[1] = double.PositiveInfinity;

        for (var q = 1; q < count; q++)
        {
            double intersection;
            while (true)
            {
                var p = vertices[last];
                intersection = (line[q] + ((double)q * q) - line[p] - ((double)p * p)) / (2.0 * (q - p));
                if (intersection > boundaries[last])
                {
                    break;
                }

                last--;
            }

            last++;
            vertices[last] = q;
            boundaries[last] = intersection;
            boundaries[last + 1] = double.PositiveInfinity;
        }

        last = 0;
        for (var q = 0; q < count; q++)
        {
            while (boundaries[last + 1] < q)
            {
                last++;
            }

            var p = vertices[last];
            values[start + (q * step)] = ((double)(q - p) * (q - p)) + line[p];
        }
    }
}
