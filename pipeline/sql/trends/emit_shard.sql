-- TRENDS_SHARD (0..127) selects the shard; epoch is a scalar subquery so it is
-- emitted even for an empty shard.
SELECT to_json({
    'e': (SELECT epoch FROM base)::VARCHAR,
    's': coalesce(map(list(sid ORDER BY sid), list(fuels)), map([]::VARCHAR[], []::JSON[]))
})
FROM stations
WHERE shard = getenv('TRENDS_SHARD')::INTEGER;
