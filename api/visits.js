
const SUPABASE_URL = process.env.SUPABASE_URL;
const SUPABASE_KEY = process.env.SUPABASE_SERVICE_ROLE_KEY;
// Số lượt truy cập mô phỏng cộng thêm để trình diễn
const DEMO_OFFSET = {
    today: 0,
    yesterday: 0,
    this_month: 500,
    last_month: 1200,
    this_year: 5000,
    last_year: 0,
    total: 5000
};

export default async function handler(req, res) {

    // Khong luu cache du lieu thong ke
    res.setHeader("Cache-Control", "no-store");

    // Kiem tra cau hinh
    if (!SUPABASE_URL || !SUPABASE_KEY) {
        return res.status(500).json({
            error: "Supabase chua duoc cau hinh"
        });
    }

    // Ham goi Supabase RPC
    async function callSupabase(functionName, data) {

        const response = await fetch(
            `${SUPABASE_URL}/rest/v1/rpc/${functionName}`,
            {
                method: "POST",

                headers: {
                    "Content-Type": "application/json",
                    "apikey": SUPABASE_KEY,
                    "Authorization": `Bearer ${SUPABASE_KEY}`
                },

                body: JSON.stringify(data)
            }
        );

        if (!response.ok) {
            const error = await response.text();
            throw new Error(error);
        }

        const result = await response.text();

        return result ? JSON.parse(result) : null;
    }

    try {

        // GHI NHAN LUOT TRUY CAP
        if (req.method === "POST") {

            const visitorId = req.body?.visitorId;

            // Kiem tra UUID
            const uuidPattern =
                /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

            if (
                typeof visitorId !== "string" ||
                !uuidPattern.test(visitorId)
            ) {
                return res.status(400).json({
                    error: "Visitor ID khong hop le"
                });
            }

            await callSupabase(
                "record_edupath_visit",
                {
                    p_visitor_id: visitorId
                }
            );

            return res.status(200).json({
                success: true
            });
        }

        // LAY THONG KE
        if (req.method === "GET") {

            const stats = await callSupabase(
                "get_edupath_stats",
                {}
            );

            const result = {};

for (const key of Object.keys(DEMO_OFFSET)) {
    result[key] = Number(stats[key] || 0) + DEMO_OFFSET[key];
}

return res.status(200).json(result);
        }

        return res.status(405).json({
            error: "Method not allowed"
        });

    } catch (error) {

        console.error("EduPath Visit API:", error);

        return res.status(500).json({
            error: "Khong the lay du lieu thong ke"
        });
    }
}
