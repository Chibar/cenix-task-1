const puppeteer = require("puppeteer");
const fs = require("fs").promises;

const productUrl = process.argv[2];
if (!productUrl) {
    console.error("Параметр 1 - ссылка на товар - обязательный");
    process.exit(1);
}

const region = process.argv[3];
if (!region) {
    console.error("Параметр 2 - регион - обязательный");
    process.exit(1);
}

console.log({ productUrl });
console.log({ region });

function sleep(ms) {
    return new Promise((resolve) => {
        setTimeout(resolve, ms);
    });
}

async function waitForPageDomLoaded(page) {
    await page.waitForSelector('[itemprop="name"]');
    console.log("Страница успешно загружена!");
}

async function createDirIfNotExists(dirPath) {
    try {
        await fs.mkdir(dirPath, { recursive: true });
        console.log(`Папка ${dirPath} создана или уже существует`);
    } catch (error) {
        console.error("Ошибка при создании папки:", error);
    }
}

async function changeRegion(page, region) {
    console.log("Ожидаем кнопку");
    await page.waitForSelector('button[class^="Region"]', {
        visible: true,
        timeout: 5000,
    });
    await sleep(1000);

    let regionButtonText = "";
    try {
        regionButtonText = await page.evaluate(() => {
            const button = document.querySelector('button[class^="Region"]');
            return (
                button?.querySelector('[class^="Region_text"]')?.innerText?.trim() || ""
            );
        });
    } catch (error) {
        console.log("Ошибка при получении текста кнопки:", error.message);
    }

    if (regionButtonText === region) {
        console.log(`Регион уже совпадает (${region}), смена не требуется`);
        return;
    }
    console.log("Клик кнопку");

    try {
        await page.evaluate(() => {
            const button = document.querySelector('button[class^="Region"]');
            if (button) button.click();
        });
    } catch (error) {
        console.log("Ошибка при клике кнопки:", error.message);
        const regionButton = await page.$('button[class^="Region"]');
        if (regionButton) {
            await regionButton.click();
        }
    }

    await page.waitForSelector('ul[class^="UiRegionListBase"]', {
        visible: true,
        timeout: 5000,
    });

    const regionData = await page.evaluate(() => {
        const items = document.querySelectorAll(
            'li[class^="UiRegionListBase_item"]',
        );
        return Array.from(items).map((item, index) => ({
            index,
            text:
                item
                    .querySelector('[class^="UiRegionListBase_button"]')
                    ?.innerText?.trim() || "",
        }));
    });

    console.log(
        "Найденные регионы:",
        regionData.map((item) => item.text),
    );

    const targetIndex = regionData.findIndex((item) => item.text === region);
    if (targetIndex !== -1) {
        console.log(`Select item "${regionData[targetIndex].text}"`);

        await page.evaluate((index) => {
            const items = document.querySelectorAll(
                'li[class^="UiRegionListBase_item"]',
            );
            if (items[index]) {
                items[index].querySelector("button").click();
            }
        }, targetIndex);

        await page.waitForSelector('ul[class^="UiRegionListBase"]', {
            hidden: true,
            timeout: 10000,
        });

        await sleep(2000);

        console.log("Регион изменён");
        return;
    }

    throw new Error(`Регион "${region}" не найден в списке`);
}

async function makeScreenshot(page, productCode) {
    await page.evaluate(async () => {
        await new Promise((resolve) => {
            let totalHeight = 0;
            const distance = 100;
            const timer = setInterval(() => {
                const scrollHeight = document.body.scrollHeight;
                window.scrollBy(0, distance);
                totalHeight += distance;
                if (totalHeight >= scrollHeight) {
                    clearInterval(timer);
                    resolve();
                }
            }, 100);
        });
    });
    await createDirIfNotExists(`./productInfo/${productCode}/${region}`);

    const screenShotName = `./productInfo/${productCode}/${region}/screenshot.jpg`;
    await page.screenshot({ path: `${screenShotName}`, fullPage: true });
    console.log(`Скриншот сохранен ${screenShotName}`);
    await page.evaluate(async () => {
        window.scrollTo(0, 0);
    });
}

async function parseProductInfo(page, productCode) {
    const productObj = {
        price: "",
        oldPrice: "",
        rating: "",
        reviewCount: "",
    };

    const productPriceWrapper = await page.waitForSelector(
        '[class^="ProductPage_buy"]',
        {
            visible: true,
            timeout: 5000,
        },
    );

    const outOfStockSelector = await productPriceWrapper.$$(
        '[class^="OutOfStockInformer_informer"]',
    );
    const outOfStockExists = outOfStockSelector?.length;
    console.log({ outOfStockExists });
    if (outOfStockExists) {
        productObj.price = outOfStockExists ? "outOfStock" : null;
    } else {
        const productPriceSelector = await productPriceWrapper.$$(
            '[class^="PriceInfo_root"] > [class^="Price_price"]',
        );
        if (productPriceSelector.length > 0) {
            const productPrice = await productPriceSelector[0].evaluate((el) => {
                console.log(el.textContent);
                return parseFloat(el.textContent.trim().replaceAll(",", "."));
            });
            productObj.price = productPrice;
        }
        const productOldPriceSelector = await productPriceWrapper.$$(
            '[class^="PriceInfo_oldPrice"] > [class^="Price_price"]',
        );

        if (productOldPriceSelector.length > 0) {
            const productOldPrice = await productOldPriceSelector[0].evaluate((el) =>
                parseFloat(el.textContent.trim().replaceAll(",", ".")),
            );
            productObj.oldPrice = productOldPrice;
        }
    }

    const productReviewWrapper = await page.waitForSelector(
        '[class^="ActionsRow_reviewsWrapper"]',
        {
            visible: true,
            timeout: 5000,
        },
    );

    const productRatingSelector = await productReviewWrapper.$$(
        'a[class^="ActionsRow_stars"]',
    );
    if (productRatingSelector.length > 0) {
        const productRatingValue = await productRatingSelector[0].evaluate((el) =>
            parseFloat(el.textContent.trim()),
        );
        productObj.rating = productRatingValue;
    }

    const productReviewCountSelector = await productReviewWrapper.$$(
        'a[class^="ActionsRow_reviews"]',
    );
    if (productReviewCountSelector.length > 0) {
        const productReviewCountValue =
            await productReviewCountSelector[0].evaluate((el) =>
                parseFloat(el.textContent.trim()),
            );
        productObj.reviewCount = productReviewCountValue;
    }

    console.log({ productObj });

    const productLines = Object.entries(productObj).map(
        ([key, value]) => `${key}=${value}`,
    );
    const productContent = productLines.join("\n");

    await createDirIfNotExists(`./productInfo/${productCode}/${region}`);

    const productInfoFileName = `./productInfo/${productCode}/${region}/product.txt`;

    await fs.writeFile(productInfoFileName, productContent, "utf8");
}

(async () => {
    let browser;
    try {
        browser = await puppeteer.launch({
            headless: false,
            args: ["--no-sandbox", "--disable-setuid-sandbox"],
        });

        const page = await browser.newPage();

        await page.setViewport({ width: 1920, height: 1080 });

        console.log("Переходим на страницу товара...");
        await page.goto(productUrl, {
            waitUntil: "networkidle2",
            timeout: 300000,
        });

        await waitForPageDomLoaded(page);

        const currentUrl = page.url();
        const productCode = currentUrl.split("/").pop();

        await changeRegion(page, region);

        await waitForPageDomLoaded(page);

        console.log("Регион установлен");

        await makeScreenshot(page, productCode);

        console.log("Скриншот сделан");

        await parseProductInfo(page, productCode);

        console.log("Информация о товаре успешно сохранена");
    } catch (error) {
        console.error("Ошибка:", error);
    } finally {
        if (browser) {
            await browser.close();
            console.log("Браузер закрыт.");
        }
    }
})();
