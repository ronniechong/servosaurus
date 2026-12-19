SELECT to_json({
    'generated_at': getenv('TRENDS_NOW'),
    'epoch': epoch::VARCHAR,
    'through': through::VARCHAR,
    'fuels': (SELECT list(DISTINCT f ORDER BY f) FROM prices),
    'states': (SELECT list(DISTINCT state ORDER BY state) FROM prices),
    'stations': (SELECT count(*) FROM stations),
    'shards': 128
}) FROM base;
