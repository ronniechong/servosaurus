SELECT to_json(list(
    {'d': d::VARCHAR, 's': state, 'f': f, 'm': m, 'p10': p10, 'p90': p90, 'n': n}
    ORDER BY d, state, f
)) FROM agg_daily;
