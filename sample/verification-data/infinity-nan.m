// Paste into Power BI Desktop: Home > Transform data > New Source > Blank Query
// > Advanced Editor, then rename the query "InfinityNaN" and close & apply.
// CSV cannot reliably carry Infinity/NaN as numbers, so this table uses M literals.
let
    Source = #table(
        type table [Time = number, Value = number],
        {
            {1, 10},
            {2, 12},
            {3, #infinity},
            {4, 9},
            {5, 11},
            {6, #nan},
            {7, 13},
            {8, 8},
            {9, 10},
            {10, 14},
            {11, 9},
            {12, 12}
        }
    )
in
    Source
