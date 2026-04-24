FROM maven:3.9-eclipse-temurin-21 AS build
WORKDIR /workspace

COPY pom.xml ./
COPY idp-server/pom.xml idp-server/pom.xml
COPY resource-as/pom.xml resource-as/pom.xml
COPY resource-server/pom.xml resource-server/pom.xml
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    mvn -pl resource-server -am -DskipTests dependency:go-offline

COPY resource-server resource-server
RUN --mount=type=cache,target=/root/.m2,sharing=locked \
    mvn -pl resource-server -am -DskipTests package

FROM eclipse-temurin:21-jre
WORKDIR /app
COPY --from=build /workspace/resource-server/target/resource-server-0.0.1-SNAPSHOT.jar app.jar
EXPOSE 9002
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
