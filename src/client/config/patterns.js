// Canonical ASCII coin patterns for Jet Rush v1.2.1
// Separates standard geometric coin formations from branded word formations.

export const BRANDED_WORD_PATTERNS = [
    {
        name: 'ARVAN',
        isWord: true,
        grid: [
            "111 111 1 1 111 1  1",
            "1 1 1 1 1 1 1 1 11 1",
            "111 11  1 1 111 1 11",
            "1 1 1 1 1 1 1 1 1  1",
            "1 1 1 1  1  1 1 1  1"
        ]
    },
    {
        name: 'EDGE',
        isWord: true,
        grid: [
            "1111 111  1111 1111",
            "1    1  1 1    1   ",
            "111  1  1 1 11 111 ",
            "1    1  1 1  1 1   ",
            "1111 111  1111 1111"
        ]
    },
    {
        name: 'VOLT',
        isWord: true,
        grid: [
            "1   1 1111 1    11111",
            "1   1 1  1 1      1  ",
            "1   1 1  1 1      1  ",
            " 1 1  1  1 1      1  ",
            "  1   1111 1111   1  "
        ]
    },
    {
        name: 'BOOST',
        isWord: true,
        grid: [
            "111  1111 1111  1111 11111",
            "1  1 1  1 1  1 1       1  ",
            "111  1  1 1  1  111    1  ",
            "1  1 1  1 1  1     1   1  ",
            "111  1111 1111 1111    1  "
        ]
    },
    {
        name: 'HAWK',
        isWord: true,
        grid: [
            "1  1  111  1   1 1  1",
            "1  1 1   1 1   1 1 1 ",
            "1111 11111 1 1 1 11  ",
            "1  1 1   1 1 1 1 1 1 ",
            "1  1 1   1  1 1  1  1"
        ]
    }
];

export const STANDARD_COIN_PATTERNS = [
    {
        name: 'LINE_HORIZONTAL',
        isWord: false,
        grid: [
            "111111111111"
        ]
    },
    {
        name: 'LINE_DOUBLE',
        isWord: false,
        grid: [
            "1111111111",
            "0000000000",
            "1111111111"
        ]
    },
    {
        name: 'SINE_WAVE',
        isWord: false,
        grid: [
            "  11      11    ",
            " 1  1    1  1   ",
            "1    1  1    1  ",
            "      11      11"
        ]
    },
    {
        name: 'ZIG_ZAG',
        isWord: false,
        grid: [
            "1       1       1",
            " 1     1 1     1 ",
            "  1   1   1   1  ",
            "   1 1     1 1   ",
            "    1       1    "
        ]
    },
    {
        name: 'DIAGONAL_ASCENT',
        isWord: false,
        grid: [
            "       11",
            "     11  ",
            "   11    ",
            " 11      ",
            "11       "
        ]
    },
    {
        name: 'DIAGONAL_DESCENT',
        isWord: false,
        grid: [
            "11       ",
            "  11     ",
            "    11   ",
            "      11 ",
            "        11"
        ]
    },
    {
        name: 'HOLO_DIAMOND',
        isWord: false,
        grid: [
            "    11    ",
            "   1  1   ",
            "  1 11 1  ",
            " 1 1  1 1 ",
            "1 1    1 1",
            " 1 1  1 1 ",
            "  1 11 1  ",
            "   1  1   ",
            "    11    "
        ]
    },
    {
        name: 'PULSE_WAVE',
        isWord: false,
        grid: [
            "  11      11      11  ",
            " 1  1    1  1    1  1 ",
            "1    1  1    1  1    1",
            "      11      11      "
        ]
    },
    {
        name: 'ARROW_RUSH',
        isWord: false,
        grid: [
            "1                 ",
            "11       1        ",
            "111     11        ",
            "111111111111111111",
            "111     11        ",
            "11       1        ",
            "1                 "
        ]
    },
    {
        name: 'DOUBLE_DIAGONAL',
        isWord: false,
        grid: [
            "1           1",
            " 1         1 ",
            "  1       1  ",
            "   1     1   ",
            "    1   1    ",
            "     1 1     ",
            "      1      "
        ]
    },
    {
        name: 'HIGH_CORRIDOR',
        isWord: false,
        grid: [
            "1111111111111111",
            "0000000000000000",
            "1111111111111111"
        ]
    },
    {
        name: 'ARCH_CORRIDOR',
        isWord: false,
        grid: [
            "  11111111  ",
            " 1        1 ",
            "1          1"
        ]
    },
    {
        name: 'WAVE_CREST',
        isWord: false,
        grid: [
            "   11    11   ",
            " 11  1111  11 ",
            "1            1"
        ]
    },
    {
        name: 'STAIRCASE_DOUBLE',
        isWord: false,
        grid: [
            "11        11",
            "  11    11  ",
            "    1111    "
        ]
    },
    {
        name: 'CHEVRON_RIGHT',
        isWord: false,
        grid: [
            "1       ",
            " 11     ",
            "   111  ",
            "     111",
            "   111  ",
            " 11     ",
            "1       "
        ]
    },
    {
        name: 'TRIPLE_STRIKE',
        isWord: false,
        grid: [
            "1111  1111  1111"
        ]
    }
];

// Unified catalog for full backward compatibility
export const COIN_PATTERNS = [
    ...BRANDED_WORD_PATTERNS,
    ...STANDARD_COIN_PATTERNS
];
