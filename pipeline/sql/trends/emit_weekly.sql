SELECT to_json(list(
    {'w': w::VARCHAR, 'b': b, 'f': f, 'm': m, 'n': n}
    ORDER BY w, b, f
)) FROM agg_weekly;
