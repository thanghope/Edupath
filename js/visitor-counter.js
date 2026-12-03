
(function () {

    const STORAGE_KEY = "edupath_visitor_id";

    // Tao UUID cho trinh duyet
    function createVisitorId() {

        if (window.crypto && crypto.randomUUID) {
            return crypto.randomUUID();
        }

        // Phuong an du phong
        return "xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx".replace(
            /[xy]/g,
            function (c) {
                const r = Math.random() * 16 | 0;

                const v = c === "x"
                    ? r
                    : (r & 0x3 | 0x8);

                return v.toString(16);
            }
        );
    }

    // Lay ID da luu hoac tao ID moi
    function getVisitorId() {

        let visitorId = localStorage.getItem(STORAGE_KEY);

        if (!visitorId) {
            visitorId = createVisitorId();

            localStorage.setItem(
                STORAGE_KEY,
                visitorId
            );
        }

        return visitorId;
    }

    // Dinh dang so
    function formatNumber(number) {

        return Number(number || 0).toLocaleString("vi-VN");
    }

    // Cap nhat giao dien
    function updateCounter(stats) {

        const fields = {
            today: "count-today",
            yesterday: "count-yesterday",
            this_month: "count-month",
            last_month: "count-last-month",
            this_year: "count-year",
            last_year: "count-last-year",
            total: "count-total"
        };

        Object.keys(fields).forEach(function (key) {

            const element = document.getElementById(
                fields[key]
            );

            if (element) {
                element.textContent = formatNumber(
                    stats[key]
                );
            }

        });

        const status = document.getElementById(
            "counter-status"
        );

        if (status) {
            status.textContent = "Dữ liệu được cập nhật trực tiếp";
        }
    }

    // Khoi chay bo dem
    async function initCounter() {

        try {

            const visitorId = getVisitorId();

            // Ghi nhan truy cap
            const visitResponse = await fetch(
                "/api/visits",
                {
                    method: "POST",

                    headers: {
                        "Content-Type": "application/json"
                    },

                    body: JSON.stringify({
                        visitorId: visitorId
                    })
                }
            );

            if (!visitResponse.ok) {
                throw new Error("Khong the ghi nhan truy cap");
            }

            // Lay du lieu thong ke
            const statsResponse = await fetch(
                "/api/visits",
                {
                    method: "GET",
                    cache: "no-store"
                }
            );

            if (!statsResponse.ok) {
                throw new Error("Khong the lay thong ke");
            }

            const stats = await statsResponse.json();

            updateCounter(stats);

        } catch (error) {

            console.error(
                "EduPath Counter Error:",
                error
            );

            const status = document.getElementById(
                "counter-status"
            );

            if (status) {
                status.textContent =
                    "Chưa thể tải dữ liệu thống kê. Vui lòng thử lại sau.";
            }
        }
    }

    // Chay sau khi HTML duoc tai
    if (document.readyState === "loading") {

        document.addEventListener(
            "DOMContentLoaded",
            initCounter
        );

    } else {

        initCounter();

    }

})();
